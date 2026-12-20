import type { ModelFileEntry } from "../types.ts";
import { buildGatewayMediaUrl, DEFAULT_GATEWAY, isValidSha256 } from "./links.ts";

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
  readonly url: string;
  readonly elapsedMs: number;
  readonly detail: string;
}

export interface VerifyOptions {
  readonly gateway?: string;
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
 * Read the gateway's attested SHA-256 from response headers. Prefers
 * `X-IQ-Digest: sha256=<hex>`, falls back to `Repr-Digest: sha-256=:<b64>:`.
 */
export function parseGatewayDigest(headers: Pick<Headers, "get">): string | null {
  const iq = headers.get("x-iq-digest");
  if (iq) {
    const match = /sha-?256=([a-f0-9]{64})/i.exec(iq);
    if (match) return match[1]!.toLowerCase();
  }
  for (const name of ["repr-digest", "content-digest"]) {
    const value = headers.get(name);
    if (!value) continue;
    const match = /sha-256=:([A-Za-z0-9+/=]+):/i.exec(value);
    if (match) {
      const hex = base64ToHex(match[1]!);
      if (hex) return hex;
    }
  }
  return null;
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
  // More bytes than expected arrived: assemble exactly what was received.
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of overflow) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Verify one on-chain file against its manifest SHA-256 and byte length.
 *
 * - `full`: downloads the payload from `/media/<sig>` and hashes it locally
 *   with `crypto.subtle.digest("SHA-256")`.
 * - `head`: for large shards, issues a HEAD request and checks Content-Length
 *   plus the digest the gateway attests in `X-IQ-Digest`. This proves the
 *   gateway serves the expected object, not a client-side hash, and the result
 *   says so.
 */
export async function verifyOnChainFile(
  file: Pick<ModelFileEntry, "sourceSig" | "chain" | "bytes" | "sha256">,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => performance.now());
  const started = now();
  const url = buildGatewayMediaUrl(file.sourceSig, file.chain, options.gateway ?? DEFAULT_GATEWAY);
  const expectedSha256 = file.sha256.toLowerCase();
  const mode = chooseVerifyMode(file.bytes, options.maxFullBytes);
  const base = { mode, expectedSha256, expectedBytes: file.bytes, url };

  if (!isValidSha256(expectedSha256)) {
    return {
      ...base,
      ok: false,
      computedSha256: null,
      gatewayDigest: null,
      receivedBytes: null,
      elapsedMs: now() - started,
      detail: "The manifest has no SHA-256 to compare against.",
    };
  }

  if (mode === "head") {
    const response = await fetchImpl(url, { method: "HEAD", credentials: "omit", signal: options.signal });
    if (!response.ok) throw new Error(`Gateway HEAD returned HTTP ${response.status}`);
    const lengthHeader = response.headers.get("content-length");
    const receivedBytes = lengthHeader && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
    const gatewayDigest = parseGatewayDigest(response.headers);
    const sizeOk = receivedBytes === file.bytes;
    const digestOk = gatewayDigest === expectedSha256;
    const ok = sizeOk && digestOk;
    let detail: string;
    if (ok) detail = "Byte length and gateway-attested SHA-256 match the manifest. Download the file to hash it locally.";
    else if (!gatewayDigest) detail = "The gateway did not expose a digest header, so only the byte length could be checked.";
    else if (!sizeOk) detail = `Byte length mismatch: gateway reports ${receivedBytes ?? "no"} bytes.`;
    else detail = "Gateway-attested SHA-256 does not match the manifest.";
    return {
      ...base,
      ok,
      computedSha256: null,
      gatewayDigest,
      receivedBytes,
      elapsedMs: now() - started,
      detail,
    };
  }

  const response = await fetchImpl(url, { credentials: "omit", signal: options.signal });
  if (!response.ok) throw new Error(`Gateway returned HTTP ${response.status}`);
  const gatewayDigest = parseGatewayDigest(response.headers);
  const body = await readBodyWithProgress(response, file.bytes, options.onProgress);
  const computedSha256 = await sha256Hex(body);
  const sizeOk = body.byteLength === file.bytes;
  const ok = sizeOk && computedSha256 === expectedSha256;
  return {
    ...base,
    ok,
    computedSha256,
    gatewayDigest,
    receivedBytes: body.byteLength,
    elapsedMs: now() - started,
    detail: ok
      ? "SHA-256 computed in this browser matches the on-chain manifest."
      : sizeOk
        ? "SHA-256 computed in this browser does not match the manifest."
        : `Received ${body.byteLength} bytes, expected ${file.bytes}.`,
  };
}
