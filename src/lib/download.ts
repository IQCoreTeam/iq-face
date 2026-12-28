import type { ModelFileEntry } from "../types.ts";
import {
  inspectGatewayDigest,
  parseContentLength,
  resolveMediaUrl,
  runAcrossGateways,
  type SleepImpl,
} from "./gateway.ts";
import { buildGatewayMediaUrl, gatewayHost, isValidSha256 } from "./links.ts";
import {
  BLOB_DOWNLOAD_MAX_BYTES,
  readResponseBytes,
  sha256Hex,
} from "./verify.ts";

export type DownloadOutcome =
  | { readonly kind: "saved"; readonly verified: true; readonly sha256: string; readonly gateway: string; readonly url: string }
  | { readonly kind: "opened"; readonly url: string; readonly gateway: string };

/**
 * Download an on-chain file across the configured IQ gateway pool.
 *
 * Files up to 256 MiB require HTTP 200, stream into memory, and are only saved
 * after expected byte length, Web Crypto SHA-256, and any supplied gateway
 * digest header all agree. On HTTP 202 preparing, stream interruption, short
 * body, or hash/digest mismatch, the bytes are discarded and the next gateway
 * is tried (with bounded Retry-After wait if needed).
 *
 * Larger files (> 256 MiB) require a usable HEAD response with HTTP 200 and
 * exact matching Content-Length before opening a direct download.
 */
export async function downloadOnChainFile(
  file: Pick<ModelFileEntry, "filename" | "sourceSig" | "chain" | "bytes" | "sha256">,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly signal?: AbortSignal;
    readonly onProgress?: (loaded: number, total: number) => void;
    readonly fetchImpl?: typeof fetch;
    readonly sleepImpl?: SleepImpl;
    readonly now?: () => number;
  } = {},
): Promise<DownloadOutcome> {
  if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0) {
    throw new Error("The manifest has no valid byte length to verify this download.");
  }

  if (file.bytes > BLOB_DOWNLOAD_MAX_BYTES) {
    const probe = await resolveMediaUrl(file, {
      gateway: options.gateway,
      gateways: options.gateways,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      sleepImpl: options.sleepImpl,
      now: options.now,
    });
    if (!probe.available || !probe.url || !probe.gateway) {
      throw new Error(probe.error ?? "No IQ gateway can currently serve this file. Retry shortly.");
    }
    window.open(probe.url, "_blank", "noopener,noreferrer");
    return { kind: "opened", url: probe.url, gateway: probe.gateway };
  }

  const expectedSha256 = file.sha256.trim().toLowerCase();
  if (!isValidSha256(expectedSha256)) {
    throw new Error("The manifest has no valid SHA-256 digest to verify this download.");
  }

  const verified = await runAcrossGateways(
    (gw) => buildGatewayMediaUrl(file.sourceSig, file.chain, gw),
    async ({ response, gateway, url }) => {
      const host = gatewayHost(gateway);
      const declaredLength = parseContentLength(response.headers);
      if (declaredLength !== null && declaredLength !== file.bytes) {
        return {
          ok: false,
          error: new Error(`Gateway ${host} reported ${declaredLength} bytes, expected ${file.bytes}.`),
        };
      }

      const digestCheck = inspectGatewayDigest(response.headers);
      if (digestCheck.status === "invalid") {
        return {
          ok: false,
          error: new Error(`Gateway ${host} sent an invalid digest header (${digestCheck.reason}).`),
        };
      }
      if (digestCheck.status === "ok" && digestCheck.sha256 !== expectedSha256) {
        return {
          ok: false,
          error: new Error(`Gateway ${host} digest header does not match manifest SHA-256.`),
        };
      }

      options.onProgress?.(0, file.bytes);
      const body = await readResponseBytes(response, file.bytes, {
        signal: options.signal,
        onProgress: options.onProgress,
        maxBytes: file.bytes,
      });

      if (body.byteLength !== file.bytes) {
        return {
          ok: false,
          error: new Error(`Gateway ${host} returned ${body.byteLength} bytes, expected ${file.bytes}.`),
        };
      }

      const sha256 = await sha256Hex(body);
      if (options.signal?.aborted) throw options.signal.reason;
      if (sha256 !== expectedSha256) {
        return {
          ok: false,
          error: new Error(`Gateway ${host} SHA-256 mismatch; discarded unverified bytes.`),
        };
      }
      if (digestCheck.status === "ok" && digestCheck.sha256 !== sha256) {
        return {
          ok: false,
          error: new Error(`Gateway ${host} digest header disagrees with downloaded bytes.`),
        };
      }

      return { ok: true, value: { body, sha256, gateway, url } };
    },
    {
      gateway: options.gateway,
      gateways: options.gateways,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      sleepImpl: options.sleepImpl,
      now: options.now,
    },
  );

  if (options.signal?.aborted) throw options.signal.reason;

  const blobBytes =
    verified.body.byteOffset === 0 && verified.body.byteLength === verified.body.buffer.byteLength
      ? verified.body
      : verified.body.slice();
  const blob = new Blob([blobBytes as BlobPart], { type: "application/octet-stream" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = file.filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  }
  return {
    kind: "saved",
    verified: true,
    sha256: verified.sha256,
    gateway: verified.gateway,
    url: verified.url,
  };
}
