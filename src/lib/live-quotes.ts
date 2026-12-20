import { BSC_IQ_CONTRACT, BSC_PUBLIC_RPC, SOLANA_PUBLIC_RPC } from "./links.ts";

/** Feature gate account for SIMD-0296 v1 (4 KB) transactions. */
export const TX_V1_FEATURE_GATE = "txv1aq4pp281K9um3tnPgkfX8UqtFT6wcVW3hNezGLL";
export const FEATURE_PROGRAM_ID = "Feature111111111111111111111111111111111111";
/** keccak256("basicFee()")[0:4] and keccak256("linkedListFee()")[0:4]. */
export const BSC_BASIC_FEE_SELECTOR = "0xb6aeecf1";
export const BSC_LINKED_LIST_FEE_SELECTOR = "0x52d170fb";

export interface JsonRpcOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export async function jsonRpc<T>(url: string, method: string, params: unknown[], options: JsonRpcOptions = {}): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 8_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    credentials: "omit",
    signal,
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const payload = (await response.json()) as { result?: T; error?: { message?: string } };
  if (payload.error) throw new Error(`${method}: ${payload.error.message ?? "RPC error"}`);
  if (payload.result === undefined) throw new Error(`${method}: empty result`);
  return payload.result;
}

export function parseHexQuantity(value: unknown): bigint {
  if (typeof value !== "string" || !/^0x[0-9a-f]*$/i.test(value)) throw new Error("Invalid hex quantity");
  return value === "0x" ? 0n : BigInt(value);
}

/** Decode the first byte of a base64 feature account: 1 means Some(activation_slot). */
export function isFeatureAccountActive(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const rec = value as { owner?: unknown; data?: unknown };
  if (rec.owner !== FEATURE_PROGRAM_ID || !Array.isArray(rec.data) || typeof rec.data[0] !== "string") return false;
  try {
    const first = atob(rec.data[0]).charCodeAt(0);
    return first === 1;
  } catch {
    return false;
  }
}

export interface SolanaLiveContext {
  readonly txV1Active: boolean;
  readonly slot: number | null;
  readonly fetchedAt: number;
}

export async function fetchSolanaLiveContext(options: JsonRpcOptions & { rpcUrl?: string } = {}): Promise<SolanaLiveContext> {
  const result = await jsonRpc<{ context?: { slot?: number }; value: unknown }>(
    options.rpcUrl ?? SOLANA_PUBLIC_RPC,
    "getAccountInfo",
    [TX_V1_FEATURE_GATE, { encoding: "base64" }],
    options,
  );
  return {
    txV1Active: isFeatureAccountActive(result.value),
    slot: typeof result.context?.slot === "number" ? result.context.slot : null,
    fetchedAt: Date.now(),
  };
}

export interface BscLiveFees {
  readonly gasPriceWei: bigint;
  readonly basicFeeWei: bigint;
  readonly linkedListFeeWei: bigint;
  readonly fetchedAt: number;
}

export async function fetchBscLiveFees(options: JsonRpcOptions & { rpcUrl?: string } = {}): Promise<BscLiveFees> {
  const rpc = options.rpcUrl ?? BSC_PUBLIC_RPC;
  const call = (data: string) => jsonRpc<string>(rpc, "eth_call", [{ to: BSC_IQ_CONTRACT, data }, "latest"], options);
  const [gasPrice, basic, linked] = await Promise.all([
    jsonRpc<string>(rpc, "eth_gasPrice", [], options),
    call(BSC_BASIC_FEE_SELECTOR),
    call(BSC_LINKED_LIST_FEE_SELECTOR),
  ]);
  return {
    gasPriceWei: parseHexQuantity(gasPrice),
    basicFeeWei: parseHexQuantity(basic),
    linkedListFeeWei: parseHexQuantity(linked),
    fetchedAt: Date.now(),
  };
}

export async function fetchSolBalanceLamports(address: string, options: JsonRpcOptions & { rpcUrl?: string } = {}): Promise<number> {
  const result = await jsonRpc<{ value: number }>(options.rpcUrl ?? SOLANA_PUBLIC_RPC, "getBalance", [address, { commitment: "confirmed" }], options);
  return result.value;
}

export async function fetchBnbBalanceWei(address: string, options: JsonRpcOptions & { rpcUrl?: string } = {}): Promise<bigint> {
  const result = await jsonRpc<string>(options.rpcUrl ?? BSC_PUBLIC_RPC, "eth_getBalance", [address, "latest"], options);
  return parseHexQuantity(result);
}
