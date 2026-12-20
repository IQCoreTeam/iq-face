import type { RawBoardArchiveRow } from "../types.ts";
import {
  buildGatewayTableUrl,
  DEFAULT_GATEWAY,
  FALLBACK_GATEWAY,
  isValidEvmTxHash,
  isValidInfoHash,
  isValidSha256,
  isValidSolanaSig,
} from "./links.ts";

function decodeBase64Utf8(encoded: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(encoded, "base64").toString("utf8");
  }
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function tryDecodeManifestBody(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  try {
    const decoded = decodeBase64Utf8(trimmed);
    const parsed = JSON.parse(decoded) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parseSolanaGatewayRows(payload: unknown): RawBoardArchiveRow[] {
  if (!payload || typeof payload !== "object") return [];
  const rows = (payload as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return [];

  const parsed: RawBoardArchiveRow[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const manifestSig =
      (isValidSolanaSig(rec.__txSignature) && rec.__txSignature.trim()) ||
      (isValidSolanaSig(rec.signature) && rec.signature.trim()) ||
      "";
    if (!manifestSig) continue;

    const body =
      tryDecodeManifestBody(rec.body) ??
      tryDecodeManifestBody(rec.data) ??
      (typeof rec.name === "string" ? rec : null);
    if (!body || typeof body.name !== "string") continue;

    const bytes =
      typeof body.bytes === "number" && Number.isSafeInteger(body.bytes) && body.bytes > 0
        ? body.bytes
        : 0;
    if (!bytes) continue;

    const sourceSig = isValidSolanaSig(body.sourceSig) ? body.sourceSig.trim() : manifestSig;
    const sha256 = isValidSha256(body.sha256) ? body.sha256.toLowerCase() : "";
    const torrent = body.torrent && typeof body.torrent === "object"
      ? (body.torrent as Record<string, unknown>)
      : null;
    const infoHash = torrent && isValidInfoHash(torrent.info_hash)
      ? torrent.info_hash.toLowerCase()
      : undefined;

    parsed.push({
      chain: "solana",
      manifestSig,
      sourceSig,
      name: body.name.trim(),
      bytes,
      mime: typeof body.mime === "string" ? body.mime : "application/octet-stream",
      sha256,
      infoHash,
      category: typeof body.category === "string" ? body.category : undefined,
      summary: typeof body.summary === "string" ? body.summary : undefined,
      url: typeof body.url === "string" ? body.url : undefined,
      blockTime: typeof rec.__blockTime === "number" ? rec.__blockTime : null,
      signer: typeof rec.__signer === "string" ? rec.__signer : undefined,
      hasPieces: Boolean(torrent && typeof torrent.pieces === "string" && torrent.pieces.length > 0),
      hasSourceSig: isValidSolanaSig(body.sourceSig),
    });
  }
  return parsed;
}

export function parseBscGatewayRows(payload: unknown): RawBoardArchiveRow[] {
  if (!payload || typeof payload !== "object") return [];
  const rows = (payload as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return [];

  const parsed: RawBoardArchiveRow[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const manifestHash =
      (isValidEvmTxHash(rec.__txHash) && rec.__txHash.trim().toLowerCase()) ||
      (isValidEvmTxHash(rec.txHash) && rec.txHash.trim().toLowerCase()) ||
      "";
    const body = tryDecodeManifestBody(rec.body) ?? rec;
    if (!manifestHash || typeof body.name !== "string") continue;

    const bytes =
      typeof body.bytes === "number" && Number.isSafeInteger(body.bytes) && body.bytes > 0
        ? body.bytes
        : 0;
    if (!bytes) continue;

    const sourceSig = isValidEvmTxHash(body.sourceTxHash)
      ? body.sourceTxHash.trim().toLowerCase()
      : manifestHash;
    const sha256 = isValidSha256(body.sha256) ? body.sha256.toLowerCase() : "";
    const torrent = body.torrent && typeof body.torrent === "object"
      ? (body.torrent as Record<string, unknown>)
      : null;
    const infoHash = torrent && isValidInfoHash(torrent.info_hash)
      ? torrent.info_hash.toLowerCase()
      : undefined;

    parsed.push({
      chain: "bsc",
      manifestSig: manifestHash,
      sourceSig,
      name: body.name.trim(),
      bytes,
      mime: typeof body.mime === "string" ? body.mime : "application/octet-stream",
      sha256,
      infoHash,
      category: typeof body.category === "string" ? body.category : undefined,
      summary: typeof body.description === "string"
        ? body.description
        : typeof body.summary === "string"
          ? body.summary
          : undefined,
      blockTime: typeof rec.__blockTime === "number" ? rec.__blockTime : null,
      signer: typeof body.who === "string" ? body.who : undefined,
      hasPieces: Boolean(torrent && typeof torrent.pieces === "string" && torrent.pieces.length > 0),
      hasSourceSig: isValidEvmTxHash(body.sourceTxHash),
    });
  }
  return parsed;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<unknown | null> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(url, {
    credentials: "omit",
    signal: combined,
  });
  if (!response.ok) return null;
  return response.json();
}

export async function fetchLiveOnChainCatalog(options?: {
  gateways?: readonly string[];
  signal?: AbortSignal;
}): Promise<{
  readonly ok: boolean;
  readonly gatewayUsed: string;
  readonly solanaRows: readonly RawBoardArchiveRow[];
  readonly bscRows: readonly RawBoardArchiveRow[];
}> {
  const gateways = options?.gateways ?? [DEFAULT_GATEWAY, FALLBACK_GATEWAY];

  for (const gateway of gateways) {
    try {
      const [solPayload, bscPayload] = await Promise.all([
        fetchJsonWithTimeout(buildGatewayTableUrl("solana", gateway), 5_500, options?.signal),
        fetchJsonWithTimeout(buildGatewayTableUrl("bsc", gateway), 5_500, options?.signal).catch(() => null),
      ]);
      if (solPayload) {
        const solanaRows = parseSolanaGatewayRows(solPayload);
        const bscRows = bscPayload ? parseBscGatewayRows(bscPayload) : [];
        return {
          ok: true,
          gatewayUsed: gateway,
          solanaRows,
          bscRows,
        };
      }
    } catch {
      if (options?.signal?.aborted) throw options.signal.reason;
    }
  }

  return {
    ok: false,
    gatewayUsed: gateways[0] ?? DEFAULT_GATEWAY,
    solanaRows: [],
    bscRows: [],
  };
}
