import type { ModelFileEntry, RawBoardArchiveRow } from "../types.ts";
import {
  buildGatewayTableUrl,
  DEFAULT_GATEWAY,
  fileTorrentUrl,
  GATEWAY_POOL,
  gatewayHost,
  isValidEvmTxHash,
  isValidInfoHash,
  isValidSha256,
  isValidSolanaSig,
  normalizeBaseUrl,
} from "./links.ts";

const FAILOVER_STATUSES = new Set([404, 415, 429, 451]);

export function shouldFailoverStatus(status: number): boolean {
  return status >= 500 || FAILOVER_STATUSES.has(status);
}

export function buildGatewayOrder(primary?: string, pool: readonly string[] = GATEWAY_POOL): string[] {
  const ordered: string[] = [];
  const push = (raw?: string) => {
    if (!raw) return;
    const norm = normalizeBaseUrl(raw);
    if (norm && !ordered.includes(norm)) ordered.push(norm);
  };
  push(primary);
  for (const gw of pool) push(gw);
  return ordered;
}

/**
 * Shared Wayfinder-style multi-gateway fetch primitive.
 * Automatically fails over on 415, 404, 429, 451, 5xx, and network/timeout errors.
 */
export async function fetchAcrossGateways(
  buildUrl: (gateway: string) => string,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly init?: RequestInit;
    readonly timeoutMs?: number;
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
  } = {},
): Promise<{
  readonly response: Response;
  readonly gateway: string;
  readonly url: string;
  readonly failedOver: boolean;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const candidates = buildGatewayOrder(options.gateway, options.gateways ?? GATEWAY_POOL);
  let lastError: Error | null = null;

  for (let i = 0; i < candidates.length; i++) {
    if (options.signal?.aborted) throw options.signal.reason;
    const gateway = candidates[i]!;
    const url = buildUrl(gateway);
    const signal =
      options.timeoutMs !== undefined
        ? options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)])
          : AbortSignal.timeout(options.timeoutMs)
        : options.signal;

    let response: Response;
    try {
      response = await fetchImpl(url, {
        credentials: "omit",
        ...options.init,
        signal,
      });
    } catch (err) {
      if (options.signal?.aborted) throw options.signal.reason;
      lastError = err instanceof Error ? err : new Error(String(err));
      continue;
    }

    if (response.ok) {
      return { response, gateway, url, failedOver: i > 0 };
    }
    await response.body?.cancel().catch(() => {});
    lastError = new Error(`Gateway ${gatewayHost(gateway)} returned HTTP ${response.status}`);
    if (!shouldFailoverStatus(response.status)) {
      throw lastError;
    }
  }

  throw lastError ?? new Error("All IQ gateways failed.");
}

export interface TorrentResolution {
  readonly available: boolean;
  readonly url: string | null;
  readonly gateway: string | null;
  readonly failedOver: boolean;
}

/**
 * Probes `/torrent/<manifest>.torrent` across the gateway pool via HEAD so UI
 * links automatically fail over on 404/415/5xx and degrade gracefully when
 * no gateway currently exposes the `.torrent` endpoint.
 */
export async function resolveTorrentUrl(
  file: Pick<ModelFileEntry, "chain" | "manifestSig" | "infoHash">,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
  } = {},
): Promise<TorrentResolution> {
  if (!fileTorrentUrl(file)) {
    return { available: false, url: null, gateway: null, failedOver: false };
  }
  try {
    const hit = await fetchAcrossGateways((gw) => fileTorrentUrl(file, gw)!, {
      gateway: options.gateway,
      gateways: options.gateways,
      init: { method: "HEAD" },
      timeoutMs: options.timeoutMs ?? 4_000,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    });
    await hit.response.body?.cancel().catch(() => {});
    return { available: true, url: hit.url, gateway: hit.gateway, failedOver: hit.failedOver };
  } catch (err) {
    if (options.signal?.aborted) throw options.signal.reason;
    return { available: false, url: null, gateway: null, failedOver: false };
  }
}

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

export async function fetchLiveOnChainCatalog(options?: {
  readonly gateways?: readonly string[];
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly ok: boolean;
  readonly gatewayUsed: string;
  readonly failedOver: boolean;
  readonly solanaRows: readonly RawBoardArchiveRow[];
  readonly bscRows: readonly RawBoardArchiveRow[];
}> {
  const gateways = options?.gateways ?? GATEWAY_POOL;

  const [solOutcome, bscOutcome] = await Promise.all([
    fetchAcrossGateways((gw) => buildGatewayTableUrl("solana", gw), {
      gateways,
      timeoutMs: 5_500,
      signal: options?.signal,
      fetchImpl: options?.fetchImpl,
    })
      .then(async (hit) => ({
        gateway: hit.gateway,
        failedOver: hit.failedOver,
        rows: parseSolanaGatewayRows(await hit.response.json()),
      }))
      .catch((err) => {
        if (options?.signal?.aborted) throw err;
        return null;
      }),
    fetchAcrossGateways((gw) => buildGatewayTableUrl("bsc", gw), {
      gateways,
      timeoutMs: 5_500,
      signal: options?.signal,
      fetchImpl: options?.fetchImpl,
    })
      .then(async (hit) => ({
        gateway: hit.gateway,
        failedOver: hit.failedOver,
        rows: parseBscGatewayRows(await hit.response.json()),
      }))
      .catch((err) => {
        if (options?.signal?.aborted) throw err;
        return null;
      }),
  ]);

  const primary = solOutcome ?? bscOutcome;
  if (primary) {
    return {
      ok: true,
      gatewayUsed: primary.gateway,
      failedOver: primary.failedOver,
      solanaRows: solOutcome?.rows ?? [],
      bscRows: bscOutcome?.rows ?? [],
    };
  }

  return {
    ok: false,
    gatewayUsed: gateways[0] ?? DEFAULT_GATEWAY,
    failedOver: false,
    solanaRows: [],
    bscRows: [],
  };
}
