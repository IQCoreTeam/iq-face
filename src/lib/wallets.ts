/**
 * Wallet discovery and connection for the publish flow.
 *
 * Solana: Wallet Standard (`wallet-standard:app-ready` / `register-wallet`
 * events) plus the legacy injected providers (Phantom, Solflare, Backpack).
 * EVM: EIP-6963 announcements plus `window.ethereum`, with a switch to BNB
 * Smart Chain (chain id 56) before the account is reported as ready.
 *
 * Connecting only reads the public address. Nothing here signs or sends a
 * transaction.
 */

export const BSC_CHAIN_ID = 56;
export const BSC_CHAIN_ID_HEX = "0x38";

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isSolanaAddress(value: unknown): value is string {
  return typeof value === "string" && SOLANA_ADDRESS_RE.test(value.trim());
}

export function isEvmAddress(value: unknown): value is string {
  return typeof value === "string" && EVM_ADDRESS_RE.test(value.trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// ---------------------------------------------------------------- Solana ---

export interface WalletStandardAccount {
  readonly address: string;
  readonly chains?: readonly string[];
}

export interface WalletStandardWallet {
  readonly name: string;
  readonly icon?: string;
  readonly chains: readonly string[];
  readonly accounts?: readonly WalletStandardAccount[];
  readonly features: Readonly<Record<string, unknown>>;
}

export interface LegacySolanaProvider {
  connect(): Promise<{ publicKey?: { toString(): string } } | void>;
  publicKey?: { toString(): string } | null;
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
}

export interface SolanaWalletHost {
  addEventListener?(type: string, listener: (event: Event) => void): void;
  removeEventListener?(type: string, listener: (event: Event) => void): void;
  dispatchEvent?(event: Event): boolean;
  phantom?: { solana?: LegacySolanaProvider };
  solflare?: LegacySolanaProvider;
  backpack?: { solana?: LegacySolanaProvider };
  solana?: LegacySolanaProvider;
}

export interface WalletOption {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly kind: "standard" | "injected";
}

export interface ConnectedSolanaWallet {
  readonly id: string;
  readonly name: string;
  readonly address: string;
}

interface DiscoveredSolanaWallet extends WalletOption {
  connect(): Promise<ConnectedSolanaWallet>;
}

export interface SolanaWalletRegistry {
  discover(): DiscoveredSolanaWallet[];
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function normalizeWalletName(name: string) {
  return name.trim().toLowerCase().replace(/\s+wallet$/i, "");
}

export function isSolanaStandardWallet(candidate: unknown): candidate is WalletStandardWallet {
  if (!isRecord(candidate) || typeof candidate.name !== "string" || !candidate.name.trim()) return false;
  if (!Array.isArray(candidate.chains) || !candidate.chains.some((c) => typeof c === "string" && c.startsWith("solana:"))) {
    return false;
  }
  if (!isRecord(candidate.features)) return false;
  const connect = candidate.features["standard:connect"];
  return isRecord(connect) && typeof connect.connect === "function";
}

async function connectStandard(wallet: WalletStandardWallet, id: string): Promise<ConnectedSolanaWallet> {
  const feature = wallet.features["standard:connect"] as {
    connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletStandardAccount[] }>;
  };
  const result = await feature.connect();
  const accounts = result?.accounts?.length ? result.accounts : wallet.accounts ?? [];
  const account = accounts.find((a) => a.chains?.some((c) => c.startsWith("solana:"))) ?? accounts[0];
  if (!account || !isSolanaAddress(account.address)) throw new Error(`${wallet.name} did not return a Solana address.`);
  return { id, name: wallet.name.trim(), address: account.address };
}

async function connectLegacy(provider: LegacySolanaProvider, name: string, id: string): Promise<ConnectedSolanaWallet> {
  const result = await provider.connect();
  const address = (result && "publicKey" in result ? result.publicKey?.toString() : undefined) ?? provider.publicKey?.toString();
  if (!isSolanaAddress(address)) throw new Error(`${name} did not return a Solana address.`);
  return { id, name, address };
}

function legacyName(provider: LegacySolanaProvider, fallback: string) {
  if (provider.isPhantom) return "Phantom";
  if (provider.isSolflare) return "Solflare";
  if (provider.isBackpack) return "Backpack";
  return fallback;
}

export function createSolanaWalletRegistry(host: SolanaWalletHost): SolanaWalletRegistry {
  const registered = new Set<WalletStandardWallet>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  function register(...wallets: readonly unknown[]) {
    const added: WalletStandardWallet[] = [];
    for (const wallet of wallets) {
      if (!isSolanaStandardWallet(wallet) || registered.has(wallet)) continue;
      registered.add(wallet);
      added.push(wallet);
    }
    if (added.length) notify();
    return () => {
      let removed = false;
      for (const wallet of added) removed = registered.delete(wallet) || removed;
      if (removed) notify();
    };
  }

  const api = Object.freeze({ register });
  const onRegister = (event: Event) => {
    const callback = (event as CustomEvent<unknown>).detail;
    if (typeof callback !== "function") return;
    try {
      (callback as (registerApi: typeof api) => void)(api);
    } catch {
      // Ignore broken third-party registration callbacks.
    }
  };

  host.addEventListener?.("wallet-standard:register-wallet", onRegister);
  try {
    if (typeof CustomEvent === "function") {
      host.dispatchEvent?.(new CustomEvent("wallet-standard:app-ready", { detail: api }));
    }
  } catch {
    // Non-DOM hosts may not support CustomEvent dispatch.
  }

  return {
    discover() {
      const options: DiscoveredSolanaWallet[] = [];
      const seen = new Set<string>();
      for (const wallet of registered) {
        const key = normalizeWalletName(wallet.name);
        if (seen.has(key)) continue;
        seen.add(key);
        const id = `standard:${key}`;
        options.push({
          id,
          name: wallet.name.trim(),
          ...(wallet.icon ? { icon: wallet.icon } : {}),
          kind: "standard",
          connect: () => connectStandard(wallet, id),
        });
      }
      const legacy: readonly (readonly [LegacySolanaProvider | undefined, string])[] = [
        [host.phantom?.solana, "Phantom"],
        [host.solflare, "Solflare"],
        [host.backpack?.solana, "Backpack"],
        [host.solana, "Solana wallet"],
      ];
      const seenProviders = new Set<LegacySolanaProvider>();
      for (const [provider, fallback] of legacy) {
        if (!provider || seenProviders.has(provider) || typeof provider.connect !== "function") continue;
        seenProviders.add(provider);
        const name = legacyName(provider, fallback);
        const key = normalizeWalletName(name);
        if (seen.has(key)) continue;
        seen.add(key);
        const id = `injected:${key}`;
        options.push({ id, name, kind: "injected", connect: () => connectLegacy(provider, name, id) });
      }
      return options;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      host.removeEventListener?.("wallet-standard:register-wallet", onRegister);
      listeners.clear();
      registered.clear();
    },
  };
}

let browserSolanaRegistry: SolanaWalletRegistry | null = null;

export function getBrowserSolanaRegistry(): SolanaWalletRegistry | null {
  if (typeof window === "undefined") return null;
  browserSolanaRegistry ??= createSolanaWalletRegistry(window as unknown as SolanaWalletHost);
  return browserSolanaRegistry;
}

// ------------------------------------------------------------------- EVM ---

export interface Eip1193Provider {
  request(args: { method: string; params?: readonly unknown[] }): Promise<unknown>;
  isMetaMask?: boolean;
  isRabby?: boolean;
  isPhantom?: boolean;
  isCoinbaseWallet?: boolean;
  providers?: readonly Eip1193Provider[];
}

export interface EvmWalletHost {
  ethereum?: Eip1193Provider;
  addEventListener?(type: string, listener: (event: Event) => void): void;
  removeEventListener?(type: string, listener: (event: Event) => void): void;
  dispatchEvent?(event: Event): boolean;
}

export interface EvmWalletOption extends WalletOption {
  readonly provider: Eip1193Provider;
}

export interface ConnectedEvmWallet {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly chainId: number;
}

export interface EvmWalletRegistry {
  discover(): EvmWalletOption[];
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function isEip1193(value: unknown): value is Eip1193Provider {
  return isRecord(value) && typeof value.request === "function";
}

function evmLegacyName(provider: Eip1193Provider, index: number) {
  if (provider.isRabby) return "Rabby";
  if (provider.isPhantom) return "Phantom";
  if (provider.isCoinbaseWallet) return "Coinbase Wallet";
  if (provider.isMetaMask) return "MetaMask";
  return index === 0 ? "Browser wallet" : `Browser wallet ${index + 1}`;
}

export function createEvmWalletRegistry(host: EvmWalletHost): EvmWalletRegistry {
  const announced = new Map<string, { name: string; icon?: string; provider: Eip1193Provider }>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const onAnnounce = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isRecord(detail) || !isRecord(detail.info) || !isEip1193(detail.provider)) return;
    const rdns = typeof detail.info.rdns === "string" ? detail.info.rdns.trim() : "";
    const name = typeof detail.info.name === "string" ? detail.info.name.trim() : "";
    if (!rdns || !name) return;
    const icon = typeof detail.info.icon === "string" ? detail.info.icon : undefined;
    announced.set(rdns, { name, ...(icon ? { icon } : {}), provider: detail.provider });
    notify();
  };
  host.addEventListener?.("eip6963:announceProvider", onAnnounce);
  try {
    host.dispatchEvent?.(new Event("eip6963:requestProvider"));
  } catch {
    // Non-DOM hosts.
  }

  return {
    discover() {
      const options: EvmWalletOption[] = [];
      const seen = new Set<Eip1193Provider>();
      for (const [rdns, entry] of announced) {
        if (seen.has(entry.provider)) continue;
        seen.add(entry.provider);
        options.push({ id: rdns, name: entry.name, ...(entry.icon ? { icon: entry.icon } : {}), kind: "standard", provider: entry.provider });
      }
      const injected = host.ethereum
        ? Array.isArray(host.ethereum.providers) && host.ethereum.providers.length
          ? host.ethereum.providers
          : [host.ethereum]
        : [];
      injected.forEach((provider, index) => {
        if (!isEip1193(provider) || seen.has(provider)) return;
        seen.add(provider);
        options.push({ id: `injected-evm-${index}`, name: evmLegacyName(provider, index), kind: "injected", provider });
      });
      return options;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      host.removeEventListener?.("eip6963:announceProvider", onAnnounce);
      listeners.clear();
      announced.clear();
    },
  };
}

let browserEvmRegistry: EvmWalletRegistry | null = null;

export function getBrowserEvmRegistry(): EvmWalletRegistry | null {
  if (typeof window === "undefined") return null;
  browserEvmRegistry ??= createEvmWalletRegistry(window as unknown as EvmWalletHost);
  return browserEvmRegistry;
}

export function parseChainId(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const parsed = /^0x[0-9a-f]+$/i.test(trimmed) ? Number.parseInt(trimmed, 16) : Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Ask the wallet to switch to BNB Smart Chain, adding the network when it is unknown (error 4902). */
export async function ensureBscChain(provider: Eip1193Provider): Promise<number> {
  const current = parseChainId(await provider.request({ method: "eth_chainId" }));
  if (current === BSC_CHAIN_ID) return current;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BSC_CHAIN_ID_HEX }] });
  } catch (error) {
    const code = isRecord(error) ? error.code : undefined;
    if (code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: BSC_CHAIN_ID_HEX,
        chainName: "BNB Smart Chain",
        nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
        rpcUrls: ["https://bsc-dataseed.bnbchain.org"],
        blockExplorerUrls: ["https://bscscan.com"],
      }],
    });
  }
  const after = parseChainId(await provider.request({ method: "eth_chainId" }));
  if (after !== BSC_CHAIN_ID) throw new Error("Switch your wallet to BNB Smart Chain (chain 56) to continue.");
  return after;
}

export async function connectEvmWallet(option: EvmWalletOption): Promise<ConnectedEvmWallet> {
  const accounts = await option.provider.request({ method: "eth_requestAccounts" });
  const address = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0].trim() : "";
  if (!isEvmAddress(address)) throw new Error(`${option.name} did not return a valid 0x address.`);
  const chainId = await ensureBscChain(option.provider);
  return { id: option.id, name: option.name, address, chainId };
}

/** Human readable message for wallet rejections and RPC errors. */
export function describeWalletError(error: unknown): string {
  if (isRecord(error)) {
    if (error.code === 4001) return "Request rejected in the wallet.";
    if (error.code === -32002) return "A wallet request is already pending. Open the wallet to continue.";
    if (typeof error.message === "string" && error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The wallet request failed.";
}
