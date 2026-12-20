import type { ModelFileEntry } from "../types.ts";
import { buildGatewayMediaUrl, DEFAULT_GATEWAY } from "./links.ts";
import { BLOB_DOWNLOAD_MAX_BYTES, sha256Hex } from "./verify.ts";

export type DownloadOutcome =
  | { readonly kind: "saved"; readonly verified: boolean; readonly sha256: string }
  | { readonly kind: "opened"; readonly url: string };

/**
 * Download an on-chain file from the gateway.
 *
 * The gateway serves `/media/<sig>` without a Content-Disposition filename, so
 * files up to 256 MiB are fetched into a Blob, hashed, and saved under their
 * real filename. Larger shards open the direct gateway URL instead of being
 * buffered in tab memory.
 */
export async function downloadOnChainFile(
  file: Pick<ModelFileEntry, "filename" | "sourceSig" | "chain" | "bytes" | "sha256">,
  options: {
    gateway?: string;
    signal?: AbortSignal;
    onProgress?: (loaded: number, total: number) => void;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<DownloadOutcome> {
  const url = buildGatewayMediaUrl(file.sourceSig, file.chain, options.gateway ?? DEFAULT_GATEWAY);
  if (file.bytes > BLOB_DOWNLOAD_MAX_BYTES) {
    window.open(url, "_blank", "noopener,noreferrer");
    return { kind: "opened", url };
  }
  const response = await (options.fetchImpl ?? fetch)(url, { credentials: "omit", signal: options.signal });
  if (!response.ok) throw new Error(`Gateway returned HTTP ${response.status}`);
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
  return { kind: "saved", verified: sha256 === file.sha256.toLowerCase() && loaded === file.bytes, sha256 };
}
