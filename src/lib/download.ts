import type { ModelFileEntry } from "../types.ts";
import { fetchAcrossGateways } from "./gateway.ts";
import { buildGatewayMediaUrl, DEFAULT_GATEWAY } from "./links.ts";
import { BLOB_DOWNLOAD_MAX_BYTES, parseGatewayDigest, sha256Hex } from "./verify.ts";

export type DownloadOutcome =
  | { readonly kind: "saved"; readonly verified: boolean; readonly sha256: string; readonly gateway: string; readonly url: string }
  | { readonly kind: "opened"; readonly url: string; readonly gateway: string };

/**
 * Download an on-chain file across the configured IQ gateway pool with automatic
 * failover on 415, 404, 429, 451, 5xx, and network errors.
 *
 * Files up to 256 MiB are fetched into a Blob, hashed with Web Crypto SHA-256,
 * and saved under their real filename. Larger shards probe HEAD across gateways
 * to find a live serving origin and open that direct URL.
 */
export async function downloadOnChainFile(
  file: Pick<ModelFileEntry, "filename" | "sourceSig" | "chain" | "bytes" | "sha256">,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly signal?: AbortSignal;
    readonly onProgress?: (loaded: number, total: number) => void;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<DownloadOutcome> {
  const buildMedia = (gw: string) => buildGatewayMediaUrl(file.sourceSig, file.chain, gw);

  if (file.bytes > BLOB_DOWNLOAD_MAX_BYTES) {
    let targetGateway = options.gateway ?? options.gateways?.[0] ?? DEFAULT_GATEWAY;
    let targetUrl = buildMedia(targetGateway);
    try {
      const probe = await fetchAcrossGateways(buildMedia, {
        gateway: options.gateway,
        gateways: options.gateways,
        init: { method: "HEAD" },
        timeoutMs: 4_000,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
      });
      await probe.response.body?.cancel().catch(() => {});
      targetGateway = probe.gateway;
      targetUrl = probe.url;
    } catch (err) {
      if (options.signal?.aborted) throw options.signal.reason;
    }
    window.open(targetUrl, "_blank", "noopener,noreferrer");
    return { kind: "opened", url: targetUrl, gateway: targetGateway };
  }

  const { response, gateway, url } = await fetchAcrossGateways(buildMedia, {
    gateway: options.gateway,
    gateways: options.gateways,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });

  const gatewayDigest = parseGatewayDigest(response.headers);
  const reader = response.body?.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.byteLength;
      options.onProgress?.(loaded, file.bytes);
    }
  } else {
    const buf = new Uint8Array(await response.arrayBuffer());
    parts.push(buf);
    loaded = buf.byteLength;
  }
  const blob = new Blob(parts as BlobPart[], { type: "application/octet-stream" });
  const sha256 = await sha256Hex(await blob.arrayBuffer());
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
  const digestConsistent = gatewayDigest === null || gatewayDigest === sha256;
  return {
    kind: "saved",
    verified: sha256 === file.sha256.toLowerCase() && loaded === file.bytes && digestConsistent,
    sha256,
    gateway,
    url,
  };
}
