import type { ModelFileEntry } from "../types.ts";
import { buildGatewayOrder, shouldFailoverStatus } from "./gateway.ts";
import {
  buildGatewayMediaUrl,
  DEFAULT_GATEWAY,
  GATEWAY_POOL,
  gatewayHost,
  isValidSha256,
} from "./links.ts";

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

/** Decode a base64 string (RFC 9530 `sha-256=:<b64>:` values) into lowercase hex. */
export function base64ToHex(b64: string): string | null {
  try {
    const binary = atob(b64.trim());
    if (binary.length !== 32) return null;
    let hex = "";
    for (let i = 0; i < binary.length; i++) hex += binary.charCodeAt(i).toString(16).padStart(2, "0");
    return hex;
  } catch {
    return null;
  }
}

/**
 * Read and cross-check the gateway's attested SHA-256 across `X-IQ-Digest`,
 * RFC 9530 `Repr-Digest`, and `Content-Digest`. Returns `null` if none are
 * present or if two present headers disagree.
 */
export function parseGatewayDigest(headers: Pick<Headers, "get">): string | null {
  const found = new Set<string>();

  const iq = headers.get("x-iq-digest")?.trim();
  if (iq) {
    const match = /^sha-?256\s*=\s*([a-f0-9]{64})$/i.exec(iq);
    if (!match) return null;
    found.add(match[1]!.toLowerCase());
  }
  for (const name of ["repr-digest", "content-digest"]) {
    const value = headers.get(name)?.trim();
    if (!value) continue;
    if (/sha-256\s*=/i.test(value)) {
      const match = /sha-256\s*=\s*:([A-Za-z0-9+/=]+):/i.exec(value);
      const hex = match ? base64ToHex(match[1]!) : null;
      if (!hex) return null;
      found.add(hex);
    }
  }

  if (found.size !== 1) return null;
  return found.values().next().value ?? null;
}

export function chooseVerifyMode(bytes: number, maxFullBytes = FULL_VERIFY_MAX_BYTES): VerifyMode {
  return bytes > 0 && bytes <= maxFullBytes ? "full" : "head";
}

async function readBodyWithProgress(
  response: Response,
  total: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  if (!response.body || typeof response.body.getReader !== "function") {
    const buf = new Uint8Array(await response.arrayBuffer());
    onProgress?.(buf.byteLength, total);
    return buf;
  }
  const reader = response.body.getReader();
  const prealloc = total > 0 ? new Uint8Array(total) : null;
  let overflow: Uint8Array[] | null = prealloc ? null : [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (prealloc && !overflow && loaded + value.byteLength <= prealloc.byteLength) {
      prealloc.set(value, loaded);
    } else {
      overflow ??= prealloc ? [prealloc.subarray(0, loaded)] : [];
      overflow.push(value);
    }
    loaded += value.byteLength;
    onProgress?.(loaded, total);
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
 * automatic multi-gateway failover on 415, 404, 429, 451, 5xx, network errors,
 * or digest/hash mismatches.
 */
export async function verifyOnChainFile(
  file: Pick<ModelFileEntry, "sourceSig" | "chain" | "bytes" | "sha256">,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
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
  let lastError: Error | null = null;

  for (let i = 0; i < candidates.length; i++) {
    if (options.signal?.aborted) throw options.signal.reason;
    const gateway = candidates[i]!;
    const url = buildGatewayMediaUrl(file.sourceSig, file.chain, gateway);
    const failedOver = i > 0;
    const base = { mode, expectedSha256, expectedBytes: file.bytes, gateway, failedOver, url };

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: mode === "head" ? "HEAD" : "GET",
        credentials: "omit",
        signal: options.signal,
      });
    } catch (err) {
      if (options.signal?.aborted) throw options.signal.reason;
      lastError = err instanceof Error ? err : new Error(String(err));
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      lastError = new Error(
        `Gateway ${gatewayHost(gateway)} ${mode === "head" ? "HEAD " : ""}returned HTTP ${response.status}`,
      );
      if (shouldFailoverStatus(response.status)) continue;
      throw lastError;
    }

    try {
      if (mode === "head") {
        await response.body?.cancel().catch(() => {});
        const lengthHeader = response.headers.get("content-length");
        const receivedBytes = lengthHeader && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
        const gatewayDigest = parseGatewayDigest(response.headers);
        const sizeOk = receivedBytes === file.bytes;
        const digestOk = gatewayDigest === expectedSha256;
        const ok = sizeOk && digestOk;
        let detail: string;
        if (ok) detail = "Byte length and gateway-attested SHA-256 match the manifest. Download the file to hash it locally.";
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
        if (ok) return result;
        lastResult = result;
        continue;
      }

      const gatewayDigest = parseGatewayDigest(response.headers);
      const body = await readBodyWithProgress(response, file.bytes, options.onProgress);
      const computedSha256 = await sha256Hex(body);
      const sizeOk = body.byteLength === file.bytes;
      const digestConsistent = gatewayDigest === null || gatewayDigest === computedSha256;
      const ok = sizeOk && computedSha256 === expectedSha256 && digestConsistent;
      const result: VerifyResult = {
        ...base,
        ok,
        computedSha256,
        gatewayDigest,
        receivedBytes: body.byteLength,
        elapsedMs: now() - started,
        detail: ok
          ? "SHA-256 computed in this browser matches the on-chain manifest."
          : !sizeOk
            ? `Received ${body.byteLength} bytes, expected ${file.bytes}.`
            : !digestConsistent
              ? "Gateway digest header disagrees with bytes computed in this browser."
              : "SHA-256 computed in this browser does not match the manifest.",
      };
      if (ok) return result;
      lastResult = result;
    } catch (err) {
      if (options.signal?.aborted) throw options.signal.reason;
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (lastResult) return lastResult;
  throw lastError ?? new Error("All IQ gateways failed verification.");
}
