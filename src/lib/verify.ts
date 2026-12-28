import type { ModelFileEntry } from "../types.ts";
import {
  base64ToHex,
  buildGatewayOrder,
  inspectGatewayDigest,
  parseContentLength,
  parseGatewayDigest,
  runAcrossGateways,
  type GatewayDigestCheck,
  type SleepImpl,
} from "./gateway.ts";
import {
  buildGatewayMediaUrl,
  DEFAULT_GATEWAY,
  GATEWAY_POOL,
  isValidSha256,
} from "./links.ts";

export { base64ToHex, inspectGatewayDigest, parseGatewayDigest, type GatewayDigestCheck };

/** Files up to this size are fully downloaded and hashed in the browser. */
export const FULL_VERIFY_MAX_BYTES = 160 * 1024 * 1024;
/** Files up to this size are downloaded as a Blob so the saved file keeps its real name. */
export const BLOB_DOWNLOAD_MAX_BYTES = 256 * 1024 * 1024;

export type VerifyMode = "full" | "head";

export interface VerifyResult {
  readonly mode: VerifyMode;
  readonly ok: boolean;
  readonly expectedSha256: string;
  readonly expectedBytes: number;
  /** SHA-256 computed locally with Web Crypto (full mode only). */
  readonly computedSha256: string | null;
  /** Digest the gateway attests in its X-IQ-Digest / Repr-Digest header. */
  readonly gatewayDigest: string | null;
  readonly receivedBytes: number | null;
  readonly gateway: string;
  readonly failedOver: boolean;
  readonly url: string;
  readonly elapsedMs: number;
  readonly detail: string;
}

export interface VerifyOptions {
  readonly gateway?: string;
  readonly gateways?: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly maxFullBytes?: number;
  readonly onProgress?: (loaded: number, total: number) => void;
  readonly now?: () => number;
  readonly sleepImpl?: SleepImpl;
}

export function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (const b of view) out += b.toString(16).padStart(2, "0");
  return out;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buffer = data instanceof Uint8Array
    ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    : data;
  const digest = await crypto.subtle.digest("SHA-256", buffer as ArrayBuffer);
  return bytesToHex(digest);
}

export function chooseVerifyMode(bytes: number, maxFullBytes = FULL_VERIFY_MAX_BYTES): VerifyMode {
  return bytes > 0 && bytes <= maxFullBytes ? "full" : "head";
}

export async function readResponseBytes(
  response: Response,
  total: number,
  options: {
    readonly signal?: AbortSignal;
    readonly onProgress?: (loaded: number, total: number) => void;
    readonly maxBytes?: number;
  } = {},
): Promise<Uint8Array> {
  if (options.signal?.aborted) throw options.signal.reason;
  if (!response.body || typeof response.body.getReader !== "function") {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (options.signal?.aborted) throw options.signal.reason;
    if (options.maxBytes !== undefined && buf.byteLength > options.maxBytes) {
      throw new Error(`Response exceeded expected size (${total} bytes).`);
    }
    options.onProgress?.(buf.byteLength, total);
    return buf;
  }

  const reader = response.body.getReader();
  const onAbort = () => {
    void reader.cancel(options.signal?.reason).catch(() => {});
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const prealloc = total > 0 ? new Uint8Array(total) : null;
  let overflow: Uint8Array[] | null = prealloc ? null : [];
  let loaded = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (options.signal?.aborted) throw options.signal.reason;
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (options.maxBytes !== undefined && loaded + value.byteLength > options.maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response exceeded expected size (${total} bytes).`);
      }
      if (prealloc && !overflow && loaded + value.byteLength <= prealloc.byteLength) {
        prealloc.set(value, loaded);
      } else {
        overflow ??= prealloc ? [prealloc.subarray(0, loaded)] : [];
        overflow.push(value);
      }
      loaded += value.byteLength;
      options.onProgress?.(loaded, total);
    }
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
  }

  if (!overflow) return prealloc ? prealloc.subarray(0, loaded) : new Uint8Array(0);
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of overflow) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Verify one on-chain file against its manifest SHA-256 and byte length with
 * strict HTTP 200 checks, 202 preparing failover + bounded Retry-After wait,
 * and automatic multi-gateway failover on errors or digest/hash mismatches.
 */
export async function verifyOnChainFile(
  file: Pick<ModelFileEntry, "sourceSig" | "chain" | "bytes" | "sha256">,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const now = options.now ?? (() => performance.now());
  const started = now();
  const candidates = buildGatewayOrder(options.gateway, options.gateways ?? GATEWAY_POOL);
  const primaryGateway = candidates[0] ?? DEFAULT_GATEWAY;
  const expectedSha256 = file.sha256.toLowerCase();
  const mode = chooseVerifyMode(file.bytes, options.maxFullBytes);

  if (!isValidSha256(expectedSha256)) {
    return {
      mode,
      ok: false,
      expectedSha256,
      expectedBytes: file.bytes,
      computedSha256: null,
      gatewayDigest: null,
      receivedBytes: null,
      gateway: primaryGateway,
      failedOver: false,
      url: buildGatewayMediaUrl(file.sourceSig, file.chain, primaryGateway),
      elapsedMs: now() - started,
      detail: "The manifest has no SHA-256 to compare against.",
    };
  }

  let lastResult: VerifyResult | null = null;

  try {
    return await runAcrossGateways(
      (gw) => buildGatewayMediaUrl(file.sourceSig, file.chain, gw),
      async ({ response, gateway, url, failedOver }) => {
        const base = { mode, expectedSha256, expectedBytes: file.bytes, gateway, failedOver, url };

        if (mode === "head") {
          await response.body?.cancel().catch(() => {});
          const receivedBytes = parseContentLength(response.headers);
          const digestCheck = inspectGatewayDigest(response.headers);
          const gatewayDigest = digestCheck.status === "ok" ? digestCheck.sha256 : null;
          const sizeOk = receivedBytes === file.bytes;
          const digestOk = gatewayDigest === expectedSha256;
          const ok = sizeOk && digestOk;
          let detail: string;
          if (ok) detail = "Byte length and gateway-attested SHA-256 match the manifest. Download the file to hash it locally.";
          else if (digestCheck.status === "invalid") detail = `Invalid gateway digest header (${digestCheck.reason}).`;
          else if (!gatewayDigest) detail = "The gateway did not expose a valid digest header, so only the byte length could be checked.";
          else if (!sizeOk) detail = `Byte length mismatch: gateway reports ${receivedBytes ?? "no"} bytes.`;
          else detail = "Gateway-attested SHA-256 does not match the manifest.";
          const result: VerifyResult = {
            ...base,
            ok,
            computedSha256: null,
            gatewayDigest,
            receivedBytes,
            elapsedMs: now() - started,
            detail,
          };
          if (ok) return { ok: true, value: result };
          lastResult = result;
          return { ok: false, error: new Error(detail) };
        }

        const digestCheck = inspectGatewayDigest(response.headers);
        const gatewayDigest = digestCheck.status === "ok" ? digestCheck.sha256 : null;
        options.onProgress?.(0, file.bytes);
        const body = await readResponseBytes(response, file.bytes, {
          signal: options.signal,
          onProgress: options.onProgress,
          maxBytes: file.bytes,
        });
        const computedSha256 = await sha256Hex(body);
        if (options.signal?.aborted) throw options.signal.reason;
        const sizeOk = body.byteLength === file.bytes;
        const digestConsistent =
          digestCheck.status === "none" ||
          (digestCheck.status === "ok" && digestCheck.sha256 === computedSha256);
        const ok = sizeOk && computedSha256 === expectedSha256 && digestConsistent;
        const detail = ok
          ? "SHA-256 computed in this browser matches the on-chain manifest."
          : !sizeOk
            ? `Received ${body.byteLength} bytes, expected ${file.bytes}.`
            : digestCheck.status === "invalid"
              ? `Gateway digest header is invalid (${digestCheck.reason}).`
              : !digestConsistent
                ? "Gateway digest header disagrees with bytes computed in this browser."
                : "SHA-256 computed in this browser does not match the manifest.";
        const result: VerifyResult = {
          ...base,
          ok,
          computedSha256,
          gatewayDigest,
          receivedBytes: body.byteLength,
          elapsedMs: now() - started,
          detail,
        };
        if (ok) return { ok: true, value: result };
        lastResult = result;
        return { ok: false, error: new Error(detail) };
      },
      {
        gateway: options.gateway,
        gateways: options.gateways,
        init: { method: mode === "head" ? "HEAD" : "GET" },
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        sleepImpl: options.sleepImpl,
      },
    );
  } catch (err) {
    if (options.signal?.aborted) throw options.signal.reason;
    if (lastResult) return lastResult;
    throw err;
  }
}
