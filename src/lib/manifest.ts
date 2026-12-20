import type { ChainId } from "../types.ts";
import { sha256Hex } from "./verify.ts";

/** Web Crypto digests one ArrayBuffer, so local hashing is capped below the 2 GiB buffer limit. */
export const LOCAL_HASH_MAX_BYTES = 2 * 1024 * 1024 * 1024 - 1;

export interface HashedDraftFile {
  readonly name: string;
  readonly bytes: number;
  readonly mime: string;
  readonly sha256: string;
}

export interface ManifestDraftInput {
  readonly file: HashedDraftFile;
  readonly chain: ChainId;
  readonly repoId: string;
  readonly task: string;
  readonly quant?: string;
  readonly license: string;
  readonly summary?: string;
}

const REPO_PART_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

export function validateRepoPart(value: string, label: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `${label} is required.`;
  if (!REPO_PART_RE.test(trimmed)) {
    return `${label} may use letters, digits, ".", "_" and "-", and must start with a letter or digit.`;
  }
  if (/\.\.|--/.test(trimmed)) return `${label} cannot contain ".." or "--".`;
  return null;
}

/**
 * Build the v7 board manifest for one file. Only facts known before publishing
 * are included: the payload signature (`sourceSig` / `sourceTxHash`) and the
 * BitTorrent piece table are written by the publisher after the payload lands
 * on chain, so they are deliberately absent here instead of placeholder values.
 */
export function buildV7ManifestDraft(input: ManifestDraftInput): Record<string, unknown> {
  const summary = input.summary?.trim() || `${input.repoId}: ${input.file.name}`;
  return {
    version: 7,
    ...(input.chain === "bsc" ? { kind: "forever-magnet", chain: "bsc" } : {}),
    name: input.file.name,
    bytes: input.file.bytes,
    mime: input.file.mime,
    sha256: input.file.sha256,
    category: "models",
    summary,
    repo: input.repoId,
    task: input.task,
    ...(input.quant ? { quant: input.quant } : {}),
    license: input.license,
  };
}

export function manifestDraftsJson(drafts: readonly Record<string, unknown>[]): string {
  return JSON.stringify(drafts.length === 1 ? drafts[0] : drafts, null, 2);
}

/** SHA-256 of a local File/Blob using Web Crypto, with read progress. */
export async function hashBlob(
  blob: Blob,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (blob.size > LOCAL_HASH_MAX_BYTES) {
    throw new Error("Files over 2 GiB cannot be hashed in a browser tab. Hash it locally with `shasum -a 256`.");
  }
  if (typeof blob.stream !== "function") {
    const buf = await blob.arrayBuffer();
    onProgress?.(buf.byteLength, blob.size);
    return sha256Hex(buf);
  }
  const out = new Uint8Array(blob.size);
  const reader = blob.stream().getReader();
  let offset = 0;
  for (;;) {
    if (signal?.aborted) {
      await reader.cancel();
      throw new DOMException("Hashing cancelled", "AbortError");
    }
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, offset);
    offset += value.byteLength;
    onProgress?.(offset, blob.size);
  }
  return sha256Hex(out.subarray(0, offset));
}
