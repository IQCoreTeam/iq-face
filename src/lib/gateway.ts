import type { ModelFileEntry, RawBoardArchiveRow } from "../types.ts";
import {
  buildGatewayMediaUrl,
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

const FAILOVER_STATUSES = new Set([403, 404, 405, 408, 415, 429, 451]);

export const DEFAULT_RETRY_AFTER_MS = 2_000;
export const MAX_PREPARE_WAIT_MS = 15_000;
export const MAX_PREPARE_RETRIES = 2;

export type SleepImpl = (ms: number, signal?: AbortSignal) => Promise<void>;

export function shouldFailoverStatus(status: number): boolean {
  return status >= 500 || (status >= 200 && status < 400 && status !== 200) || FAILOVER_STATUSES.has(status);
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

export function parseRetryAfterMs(header: string | null, nowMs = Date.now()): number {
  const trimmed = header?.trim();
  if (!trimmed) return DEFAULT_RETRY_AFTER_MS;
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1_000;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return Math.max(0, parsed - nowMs);
  }
  return DEFAULT_RETRY_AFTER_MS;
}

export function parseContentLength(headers: Pick<Headers, "get">): number | null {
  const raw = headers.get("content-length")?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export type GatewayDigestCheck =
  | { readonly status: "none" }
  | { readonly status: "ok"; readonly sha256: string }
  | { readonly status: "invalid"; readonly reason: string };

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
 * Inspect `X-IQ-Digest`, RFC 9530 `Repr-Digest`, and `Content-Digest`,
 * distinguishing "no digest supplied" from malformed or disagreeing headers.
 */
export function inspectGatewayDigest(headers: Pick<Headers, "get">): GatewayDigestCheck {
  const found = new Set<string>();
  let sawAny = false;

  const iq = headers.get("x-iq-digest")?.trim();
  if (iq) {
    sawAny = true;
    const match = /^sha-?256\s*=\s*([a-f0-9]{64})$/i.exec(iq);
    if (!match) return { status: "invalid", reason: "malformed X-IQ-Digest header" };
    found.add(match[1]!.toLowerCase());
  }
  for (const name of ["repr-digest", "content-digest"]) {
    const value = headers.get(name)?.trim();
    if (!value) continue;
    for (const part of value.split(",")) {
      const item = part.trim();
      if (!item) continue;
      if (!/^sha-256\s*=/i.test(item)) {
        if (/sha-256\s*=/i.test(item)) {
          return { status: "invalid", reason: `malformed ${name} header` };
        }
        continue;
      }
      sawAny = true;
      const match = /^sha-256\s*=\s*:([A-Za-z0-9+/=]+):(?:\s*;.*)?$/i.exec(item);
      const hex = match ? base64ToHex(match[1]!) : null;
      if (!hex) return { status: "invalid", reason: `malformed ${name} header` };
      found.add(hex);
    }
  }

  if (!sawAny) return { status: "none" };
  if (found.size !== 1) return { status: "invalid", reason: "conflicting gateway digest headers" };
  return { status: "ok", sha256: found.values().next().value! };
}

/**
 * Read and cross-check the gateway's attested SHA-256 across `X-IQ-Digest`,
 * RFC 9530 `Repr-Digest`, and `Content-Digest`. Returns `null` if none are
 * present or if two present headers disagree.
 */
export function parseGatewayDigest(headers: Pick<Headers, "get">): string | null {
  const check = inspectGatewayDigest(headers);
  return check.status === "ok" ? check.sha256 : null;
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface GatewayResponseHit {
  readonly response: Response;
  readonly gateway: string;
  readonly url: string;
  readonly failedOver: boolean;
}

export type GatewayConsumeResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

/**
 * Shared multi-gateway execution loop.
 *
 * Requires HTTP 200 before invoking `consume`. On HTTP 202 ("preparing"), tries
 * all remaining gateways first, then honors `Retry-After` within a bounded wait
 * (`MAX_PREPARE_WAIT_MS` / `MAX_PREPARE_RETRIES`) while preserving `AbortSignal`
 * cancellation. Any 404/415/429/451/5xx, network error, or rejected `consume`
 * response discards the attempt and fails over to the next gateway.
 */
export async function runAcrossGateways<T>(
  buildUrl: (gateway: string) => string,
  consume: (hit: GatewayResponseHit) => Promise<GatewayConsumeResult<T>>,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly init?: RequestInit;
    readonly timeoutMs?: number;
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly sleepImpl?: SleepImpl;
    readonly now?: () => number;
  } = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? sleepWithSignal;
  const now = options.now ?? (() => Date.now());
  const candidates = buildGatewayOrder(options.gateway, options.gateways ?? GATEWAY_POOL);
  let lastError: Error | null = null;

  interface PreparingHost {
    readonly gateway: string;
    readonly failedOver: boolean;
    remainingMs: number;
  }
  const preparing = new Map<string, PreparingHost>();

  const attemptGateway = async (gateway: string, failedOver: boolean): Promise<{ done: true; value: T } | { done: false }> => {
    if (options.signal?.aborted) throw options.signal.reason;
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
      preparing.delete(gateway);
      lastError = err instanceof Error ? err : new Error(String(err));
      return { done: false };
    }

    if (response.status === 202) {
      await response.body?.cancel().catch(() => {});
      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), now());
      preparing.set(gateway, {
        gateway,
        failedOver,
        remainingMs: retryAfterMs,
      });
      lastError = new Error(
        `Gateway ${gatewayHost(gateway)} is preparing this asset (HTTP 202). Retry shortly.`,
      );
      return { done: false };
    }

    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      preparing.delete(gateway);
      lastError = new Error(`Gateway ${gatewayHost(gateway)} returned HTTP ${response.status}`);
      if (!shouldFailoverStatus(response.status) && preparing.size === 0) {
        throw lastError;
      }
      return { done: false };
    }

    preparing.delete(gateway);
    try {
      const outcome = await consume({ response, gateway, url, failedOver });
      if (outcome.ok) {
        return { done: true, value: outcome.value };
      }
      await response.body?.cancel().catch(() => {});
      lastError = outcome.error;
      return { done: false };
    } catch (err) {
      await response.body?.cancel().catch(() => {});
      if (options.signal?.aborted) throw options.signal.reason;
      lastError = err instanceof Error ? err : new Error(String(err));
      return { done: false };
    }
  };

  for (let i = 0; i < candidates.length; i++) {
    const attempt = await attemptGateway(candidates[i]!, i > 0);
    if (attempt.done) return attempt.value;
  }

  let totalWaitedMs = 0;
  let prepareRound = 0;
  while (preparing.size > 0 && prepareRound < MAX_PREPARE_RETRIES) {
    if (options.signal?.aborted) throw options.signal.reason;
    let minDelayMs = Infinity;
    for (const entry of preparing.values()) {
      if (entry.remainingMs < minDelayMs) minDelayMs = entry.remainingMs;
    }
    if (!Number.isFinite(minDelayMs) || totalWaitedMs + minDelayMs > MAX_PREPARE_WAIT_MS) {
      break;
    }

    await sleepImpl(minDelayMs, options.signal);
    if (options.signal?.aborted) throw options.signal.reason;
    totalWaitedMs += minDelayMs;
    prepareRound += 1;

    const due: PreparingHost[] = [];
    for (const entry of preparing.values()) {
      entry.remainingMs = Math.max(0, entry.remainingMs - minDelayMs);
      if (entry.remainingMs === 0) due.push(entry);
    }
    for (const entry of due) {
      const attempt = await attemptGateway(entry.gateway, entry.failedOver);
      if (attempt.done) return attempt.value;
    }
  }

  throw lastError ?? new Error("All IQ gateways failed.");
}

/**
 * Shared Wayfinder-style multi-gateway fetch primitive.
 * Requires HTTP 200; fails over on 202 (trying other hosts first, then bounded
 * Retry-After wait), 403, 404, 408, 415, 429, 451, 5xx, and network/timeout errors.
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
    readonly sleepImpl?: SleepImpl;
    readonly now?: () => number;
  } = {},
): Promise<GatewayResponseHit> {
  return runAcrossGateways(
    buildUrl,
    async (hit) => ({ ok: true, value: hit }),
    options,
  );
}

export interface MediaResolution {
  readonly available: boolean;
  readonly url: string | null;
  readonly gateway: string | null;
  readonly failedOver: boolean;
  readonly contentLength: number | null;
  readonly gatewayDigest: string | null;
  readonly error?: string;
}

/**
 * Probes `/media/<sourceSig>` for one individual file via HEAD, requiring HTTP 200
 * and an exact matching Content-Length before declaring the host usable.
 */
export async function resolveMediaUrl(
  file: Pick<ModelFileEntry, "sourceSig" | "chain" | "bytes" | "sha256">,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly sleepImpl?: SleepImpl;
    readonly now?: () => number;
  } = {},
): Promise<MediaResolution> {
  const expectedSha256 = file.sha256.trim().toLowerCase();
  const hasExpectedSha = isValidSha256(expectedSha256);

  try {
    return await runAcrossGateways(
      (gw) => buildGatewayMediaUrl(file.sourceSig, file.chain, gw),
      async ({ response, gateway, url, failedOver }) => {
        await response.body?.cancel().catch(() => {});
        const contentLength = parseContentLength(response.headers);
        if (file.bytes > 0) {
          if (contentLength !== file.bytes) {
            return {
              ok: false,
              error: new Error(
                `Gateway ${gatewayHost(gateway)} HEAD reported ${contentLength ?? "no"} bytes, expected ${file.bytes}.`,
              ),
            };
          }
        } else if (contentLength === null || contentLength <= 0) {
          return {
            ok: false,
            error: new Error(`Gateway ${gatewayHost(gateway)} HEAD did not report a usable Content-Length.`),
          };
        }

        const digest = inspectGatewayDigest(response.headers);
        if (digest.status === "invalid") {
          return {
            ok: false,
            error: new Error(`Gateway ${gatewayHost(gateway)} sent an invalid digest header (${digest.reason}).`),
          };
        }
        if (digest.status === "ok" && hasExpectedSha && digest.sha256 !== expectedSha256) {
          return {
            ok: false,
            error: new Error(`Gateway ${gatewayHost(gateway)} digest header does not match manifest SHA-256.`),
          };
        }

        return {
          ok: true,
          value: {
            available: true,
            url,
            gateway,
            failedOver,
            contentLength,
            gatewayDigest: digest.status === "ok" ? digest.sha256 : null,
          },
        };
      },
      {
        gateway: options.gateway,
        gateways: options.gateways,
        init: { method: "HEAD" },
        timeoutMs: options.timeoutMs ?? 4_000,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        sleepImpl: options.sleepImpl,
        now: options.now,
      },
    );
  } catch (err) {
    if (options.signal?.aborted) throw options.signal.reason;
    return {
      available: false,
      url: null,
      gateway: null,
      failedOver: false,
      contentLength: null,
      gatewayDigest: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface TorrentResolution {
  readonly available: boolean;
  readonly url: string | null;
  readonly gateway: string | null;
  readonly failedOver: boolean;
}

/**
 * Probes `/torrent/<manifest>.torrent` for one individual file across the gateway
 * pool via HEAD, requiring HTTP 200 and non-status content headers.
 */
export async function resolveTorrentUrl(
  file: Pick<ModelFileEntry, "chain" | "manifestSig" | "infoHash">,
  options: {
    readonly gateway?: string;
    readonly gateways?: readonly string[];
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly sleepImpl?: SleepImpl;
    readonly now?: () => number;
  } = {},
): Promise<TorrentResolution> {
  if (!fileTorrentUrl(file)) {
    return { available: false, url: null, gateway: null, failedOver: false };
  }
  try {
    return await runAcrossGateways(
      (gw) => fileTorrentUrl(file, gw)!,
      async ({ response, gateway, url, failedOver }) => {
        await response.body?.cancel().catch(() => {});
        const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
        if (contentType.includes("text/html") || contentType.includes("application/json")) {
          return {
            ok: false,
            error: new Error(`Gateway ${gatewayHost(gateway)} returned non-torrent content-type (${contentType}).`),
          };
        }
        const length = parseContentLength(response.headers);
        if (length !== null && length <= 0) {
          return {
            ok: false,
            error: new Error(`Gateway ${gatewayHost(gateway)} reported an empty .torrent response.`),
          };
        }
        return {
          ok: true,
          value: { available: true, url, gateway, failedOver },
        };
      },
      {
        gateway: options.gateway,
        gateways: options.gateways,
        init: { method: "HEAD" },
        timeoutMs: options.timeoutMs ?? 4_000,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        sleepImpl: options.sleepImpl,
        now: options.now,
      },
    );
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
