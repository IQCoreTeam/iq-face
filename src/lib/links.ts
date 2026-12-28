import type { ChainId, ModelFileEntry } from "../types.ts";

export const DEFAULT_GATEWAY_POOL: readonly string[] = [
  "https://gateway.iqlabs.dev",
  "https://gateway.solanainternet.com",
];
export const SOLANA_BOARD_PDA = "H1jcnTCaMhN6fsT81QyvpBLiNfXeeGn8j2LGTNHsd3f4";
export const BSC_IQ_CONTRACT = "0x88af59e58C7E5DcbE7cc12972B90cff3fEEF7223";
export const BSC_DB_ROOT = "iq6900-codein-feed-v1";
export const BSC_TABLE_NAME = "global-feed";
export const INSCRIBE_CODES_URL = "https://inscribe.codes";
export const IQ_LABS_URL = "https://iqlabs.dev";
export const SOLANA_PUBLIC_RPC = "https://solana-rpc.publicnode.com";
export const BSC_PUBLIC_RPC = "https://bsc-dataseed.bnbchain.org";

const SOLANA_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const EVM_TX_RE = /^0x[a-f0-9]{64}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const INFOHASH_RE = /^[a-f0-9]{40}$/i;

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function parseHttpGatewayUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = normalizeBaseUrl(raw);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return normalizeBaseUrl(parsed.href);
  } catch {
    return null;
  }
}

/**
 * Resolve the ordered multi-gateway pool from Vite env vars (`VITE_IQ_GATEWAY_URL`
 * and optional comma-separated `VITE_IQ_GATEWAY_FALLBACKS`), always appending the
 * default multi-domain pool so the hub never depends on a single gateway domain.
 */
export function resolveGatewayPool(
  env: {
    readonly VITE_IQ_GATEWAY_URL?: string;
    readonly VITE_IQ_GATEWAY_FALLBACKS?: string;
  } = import.meta.env ?? {},
): readonly string[] {
  const pool: string[] = [];
  const push = (raw: string | undefined) => {
    const valid = parseHttpGatewayUrl(raw);
    if (valid && !pool.includes(valid)) pool.push(valid);
  };

  push(env.VITE_IQ_GATEWAY_URL);
  if (typeof env.VITE_IQ_GATEWAY_FALLBACKS === "string") {
    for (const part of env.VITE_IQ_GATEWAY_FALLBACKS.split(",")) {
      push(part);
    }
  }
  for (const fallback of DEFAULT_GATEWAY_POOL) {
    push(fallback);
  }
  return pool;
}

export const GATEWAY_POOL: readonly string[] = resolveGatewayPool();
export const DEFAULT_GATEWAY = GATEWAY_POOL[0]!;
export const FALLBACK_GATEWAY = GATEWAY_POOL[1] ?? DEFAULT_GATEWAY_POOL[1]!;

export function gatewayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function isValidSolanaSig(value: unknown): value is string {
  return typeof value === "string" && SOLANA_SIG_RE.test(value.trim());
}

export function isValidEvmTxHash(value: unknown): value is string {
  return typeof value === "string" && EVM_TX_RE.test(value.trim());
}

export function isValidSha256(value: unknown): value is string {
  return typeof value === "string" && SHA256_RE.test(value.trim());
}

export function isValidInfoHash(value: unknown): value is string {
  return typeof value === "string" && INFOHASH_RE.test(value.trim());
}

export function buildGatewayMediaUrl(
  sourceSig: string,
  chain: ChainId = "solana",
  gateway = DEFAULT_GATEWAY,
): string {
  const origin = normalizeBaseUrl(gateway);
  const cleanSig = encodeURIComponent(sourceSig.trim());
  if (chain === "bsc") {
    return `${origin}/media/${cleanSig}?network=bsc`;
  }
  return `${origin}/media/${cleanSig}`;
}

export function buildGatewayViewUrl(
  sig: string,
  chain: ChainId = "solana",
  gateway = DEFAULT_GATEWAY,
): string {
  const origin = normalizeBaseUrl(gateway);
  const cleanSig = encodeURIComponent(sig.trim());
  if (chain === "bsc") {
    return `${origin}/view/${cleanSig}?network=bsc`;
  }
  return `${origin}/view/${cleanSig}`;
}

export function buildTorrentWebSeedUrl(
  manifestSig: string,
  gateway = DEFAULT_GATEWAY,
): string {
  const origin = normalizeBaseUrl(gateway);
  return `${origin}/torrent/${encodeURIComponent(manifestSig.trim())}.torrent`;
}

/**
 * The gateway builds .torrent files from Solana v7 manifests only, so a link is
 * offered only when the file has a real Solana manifest signature and infohash.
 */
export function fileTorrentUrl(
  file: Pick<ModelFileEntry, "chain" | "manifestSig" | "infoHash">,
  gateway = DEFAULT_GATEWAY,
): string | null {
  if (file.chain !== "solana") return null;
  if (!isValidSolanaSig(file.manifestSig) || !isValidInfoHash(file.infoHash)) return null;
  return buildTorrentWebSeedUrl(file.manifestSig, gateway);
}

export function buildWebSeedMagnetUri(
  file: Pick<ModelFileEntry, "filename" | "sourceSig" | "manifestSig" | "infoHash" | "chain">,
  gateway = DEFAULT_GATEWAY,
  torrentGateway: string | null | undefined = gateway,
): string | null {
  if (!file.infoHash || !isValidInfoHash(file.infoHash)) {
    return null;
  }
  const infoHash = file.infoHash.toLowerCase();
  const ws = buildGatewayMediaUrl(file.sourceSig, file.chain, gateway);
  const params = new URLSearchParams({ dn: file.filename, ws });
  if (
    torrentGateway &&
    file.chain === "solana" &&
    file.manifestSig &&
    isValidSolanaSig(file.manifestSig)
  ) {
    const origin = normalizeBaseUrl(torrentGateway);
    params.set("tr", `${origin}/announce/${encodeURIComponent(file.manifestSig.trim())}`);
    params.set("xs", buildTorrentWebSeedUrl(file.manifestSig, origin));
  }
  return `magnet:?xt=urn:btih:${infoHash}&${params.toString()}`;
}

export function buildExplorerTxUrl(sig: string, chain: ChainId = "solana"): string {
  const clean = encodeURIComponent(sig.trim());
  if (chain === "bsc") {
    return `https://bscscan.com/tx/${clean}`;
  }
  return `https://solscan.io/tx/${clean}`;
}

export function buildSolscanAccountUrl(address: string): string {
  return `https://solscan.io/account/${encodeURIComponent(address.trim())}`;
}

export function buildBscAddressUrl(address: string): string {
  return `https://bscscan.com/address/${encodeURIComponent(address.trim())}`;
}

export function buildGatewayTableUrl(chain: ChainId = "solana", gateway = DEFAULT_GATEWAY): string {
  const origin = normalizeBaseUrl(gateway);
  if (chain === "bsc") {
    return `${origin}/table/${encodeURIComponent(BSC_DB_ROOT)}/${encodeURIComponent(BSC_TABLE_NAME)}/rows?network=bsc&kind=forever-magnet&limit=50`;
  }
  return `${origin}/table/${encodeURIComponent(SOLANA_BOARD_PDA)}/rows?limit=100`;
}

export function buildInscribeHandoffUrl(): string {
  return `${normalizeBaseUrl(INSCRIBE_CODES_URL)}/`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) {
    const kib = bytes / 1024;
    return `${kib >= 100 ? kib.toFixed(0) : kib.toFixed(1)} KiB`;
  }
  if (bytes < 1024 ** 3) {
    return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  }
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

export function formatExactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  return `${Math.round(bytes).toLocaleString("en-US")} B`;
}

export function shortHash(value: string, head = 6, tail = 4): string {
  const clean = value.trim();
  if (tail <= 0) return clean.slice(0, head);
  if (clean.length <= head + tail + 3) return clean;
  return `${clean.slice(0, head)}...${clean.slice(-tail)}`;
}

export function formatRelativeTime(unixSeconds: number | null, nowSeconds = Math.floor(Date.now() / 1000)): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return "unknown";
  const diff = Math.max(0, nowSeconds - unixSeconds);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  const days = Math.floor(diff / 86_400);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

export function formatUtcDate(unixSeconds: number | null): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return "unknown";
  return new Date(unixSeconds * 1000).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}
