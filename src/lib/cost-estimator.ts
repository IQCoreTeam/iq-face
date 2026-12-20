import type { ModelFormat, QuantTag } from "../types.ts";
import { inferFormatFromFilename, inferQuantFromFilename } from "./grouping.ts";

// ---------------------------------------------------------------------------
// Solana IQ (mirrors the publisher's funding quote and the constants of
// @iqlabs-official/solana-sdk: CHUNK_SIZE 850, CHUNK_SIZE_V1 3600,
// DIRECT_METADATA_MAX_BYTES 700 / 3400, DEFAULT_LINKED_LIST_THRESHOLD 10).
// ---------------------------------------------------------------------------
export const SOLANA_LAMPORTS_PER_SOL = 1_000_000_000;
export const SOLANA_BASE_TX_FEE_LAMPORTS = 5_000;
export const SOLANA_LEGACY_CHUNK_SIZE = 850;
export const SOLANA_TXV1_CHUNK_SIZE = 3_600;
export const SOLANA_LEGACY_INLINE_MAX = 700;
export const SOLANA_TXV1_INLINE_MAX = 3_400;
export const SOLANA_LINKED_LIST_THRESHOLD = 10;
export const SOLANA_TPU_BLAST_BATCH_SIZE = 50;
export const SOLANA_INLINE_PROTOCOL_FEE_LAMPORTS = 1_000_000;
export const SOLANA_SHORT_SESSION_FEE_LAMPORTS = 3_000_000;
export const SOLANA_LINKED_SESSION_FEE_LAMPORTS = 5_000_000;
export const SOLANA_SESSION_RENT_SPACE = 94;
export const SOLANA_CODE_ACCOUNT_SPACE = 4_215;
export const SOLANA_USER_INVENTORY_SPACE = 4_213;
export const SOLANA_USER_STATE_SPACE = 1_146;
/** Publisher service fee: 0.005 SOL per MiB of original bytes (rounded up). */
export const SOLANA_PUBLISHER_FEE_LAMPORTS_PER_MIB = 5_000_000;
/** Typical size of a v7 manifest with a BitTorrent piece table. */
export const DEFAULT_MANIFEST_BYTES = 900;
export const SOLANA_TPU_CHUNKS_PER_SECOND = 180;

/** Rent-exempt minimum for an account of `space` bytes (current mainnet rent parameters). */
export function solanaRentExemptLamports(space: number): number {
  return (128 + Math.max(0, Math.round(space))) * 6_960;
}

// ---------------------------------------------------------------------------
// BSC IQ (matches @iqlabs-official/ethereum-sdk@0.4.5 and receipts measured on
// contract 0x88af59...7223: 3,375,940 gas per full 81,600 B sendCode batch,
// 358,340 gas of finalize and index txs per file).
// ---------------------------------------------------------------------------
export const BSC_CHUNK_SIZE = 850;
export const BSC_CHUNKS_PER_BATCH = 96;
export const BSC_DIRECT_METADATA_MAX_BYTES = 700;
export const BSC_BASIC_FEE_WEI = 500_000_000_000_000n; // 0.0005 BNB (contract basicFee())
export const BSC_LINKED_LIST_FEE_WEI = 1_500_000_000_000_000n; // 0.0015 BNB (contract linkedListFee())
export const BSC_DEFAULT_GAS_PRICE_WEI = 50_000_000n; // 0.05 Gwei, current BSC floor
export const EVM_BASE_TX_GAS = 21_000n;
/** Measured EIP-7623 gas per base64 payload byte inside a sendCode batch, times 1000. */
export const BSC_GAS_PER_PAYLOAD_BYTE_MILLI = 41_114n;
export const BSC_FINALIZE_GAS_PER_FILE = 358_340n;
export const BSC_SECONDS_PER_TX = 0.8;
/** Above this per file, Solana is the better home for weights (cost and gateway read limits). */
export const BSC_RECOMMENDED_MAX_FILE_BYTES = 25 * 1024 * 1024;
/** The gateway's current single-file ceiling for BSC media reads. */
export const BSC_GATEWAY_MAX_FILE_BYTES = 96 * 1024 * 1024;

export interface DetectedFileSpec {
  readonly name: string;
  readonly bytes: number;
  readonly format: ModelFormat | "JSON" | "Text" | "Binary";
  readonly quant: QuantTag | "N/A";
}

export interface SolanaCostEstimate {
  readonly chain: "solana";
  readonly profile: "txv1" | "legacy";
  readonly rawBytes: number;
  readonly encodedBase64Bytes: number;
  readonly chunkCount: number;
  readonly sessionCount: number;
  readonly tpuBlastBatches: number;
  readonly totalTxCount: number;
  readonly networkFeeSol: number;
  readonly protocolFeeSol: number;
  readonly publisherFeeSol: number;
  readonly burnerSetupRentSol: number;
  /** SOL actually spent: network fees, IQ protocol fees, publisher fee and setup rent. */
  readonly estimatedTotalSol: number;
  /** What the upload burner is funded with, including refundable rent and a 10% tx buffer. */
  readonly fundingSol: number;
  readonly estimatedSeconds: number;
}

export interface BscCostEstimate {
  readonly chain: "bsc";
  readonly rawBytes: number;
  readonly encodedBase64Bytes: number;
  readonly chunkCount: number;
  readonly batchCount: number;
  readonly totalTxCount: number;
  readonly gasPriceWei: bigint;
  readonly totalGas: bigint;
  readonly protocolFeeBnb: number;
  readonly estimatedGasFeeBnb: number;
  readonly estimatedTotalBnb: number;
  readonly recommendedFundingBnb: number;
  readonly estimatedSeconds: number;
  readonly largestFileBytes: number;
  readonly exceedsRecommended: boolean;
  readonly exceedsGatewayLimit: boolean;
}

export function detectFileSpec(name: string, bytes: number): DetectedFileSpec {
  const lower = name.toLowerCase();
  if (lower.endsWith(".gguf")) return { name, bytes, format: "GGUF", quant: inferQuantFromFilename(name) };
  if (lower.endsWith(".onnx") || lower.endsWith(".onnx_data")) {
    return { name, bytes, format: "ONNX", quant: inferQuantFromFilename(name) };
  }
  if (lower.endsWith(".safetensors")) {
    return { name, bytes, format: "Safetensors", quant: inferQuantFromFilename(name) };
  }
  if (lower.endsWith(".json")) return { name, bytes, format: "JSON", quant: "N/A" };
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return { name, bytes, format: "Text", quant: "N/A" };
  return { name, bytes, format: "Binary", quant: "N/A" };
}

export function detectPrimaryRepoFormat(files: readonly { name: string }[]): {
  readonly format: ModelFormat;
  readonly quant: QuantTag;
} | null {
  for (const file of files) {
    if (/\.(gguf|onnx|onnx_data|safetensors)$/i.test(file.name)) {
      return { format: inferFormatFromFilename(file.name), quant: inferQuantFromFilename(file.name) };
    }
  }
  return null;
}

/** MIME type for a dropped file, preferring the browser's value when it is specific. */
export function guessMime(name: string, browserType = ""): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
  if (browserType && browserType !== "application/x-unknown") return browserType;
  return "application/octet-stream";
}

interface SolanaObjectCost {
  readonly chunks: number;
  readonly txs: number;
  readonly protocolLamports: number;
}

function solanaObjectCost(bytes: number, chunkSize: number, inlineMax: number, metadataBytes = 120): SolanaObjectCost {
  const encoded = 4 * Math.ceil(Math.max(1, bytes) / 3);
  const chunks = Math.max(1, Math.ceil(encoded / chunkSize));
  if (encoded <= chunkSize && encoded + metadataBytes <= inlineMax) {
    return { chunks: 1, txs: 1, protocolLamports: SOLANA_INLINE_PROTOCOL_FEE_LAMPORTS };
  }
  const linked = chunks >= SOLANA_LINKED_LIST_THRESHOLD;
  return {
    chunks,
    txs: chunks + 1,
    protocolLamports: linked
      ? SOLANA_LINKED_SESSION_FEE_LAMPORTS + solanaRentExemptLamports(SOLANA_SESSION_RENT_SPACE)
      : SOLANA_SHORT_SESSION_FEE_LAMPORTS,
  };
}

export function publisherFeeLamports(bytes: number): number {
  const mib = 1024 * 1024;
  return Math.ceil((Math.max(1, Math.round(bytes)) * SOLANA_PUBLISHER_FEE_LAMPORTS_PER_MIB) / mib);
}

function toSizes(rawBytes: number | readonly number[], fileCount?: number): number[] {
  const sizes = typeof rawBytes === "number"
    ? splitEvenly(rawBytes, Math.max(1, Math.round(fileCount ?? 1)))
    : rawBytes.length ? [...rawBytes] : [1];
  return sizes.map((b) => Math.max(1, Math.round(b)));
}

function splitEvenly(total: number, parts: number): number[] {
  const safeTotal = Math.max(1, Math.round(total));
  const base = Math.floor(safeTotal / parts);
  return Array.from({ length: parts }, (_, i) => (i === parts - 1 ? safeTotal - base * (parts - 1) : base));
}

/**
 * Quote a Solana IQ publish. Each file becomes one archive: a payload session
 * (txv1 3,600 B chunks when the SIMD-0296 feature gate is active, otherwise
 * legacy 850 B chunks) plus a legacy-profile v7 manifest.
 */
export function estimateSolanaIqCost(
  rawBytes: number | readonly number[],
  options: {
    includeBurnerSetup?: boolean;
    fileCount?: number;
    txV1Active?: boolean;
    includePublisherFee?: boolean;
    manifestBytes?: number;
  } = {},
): SolanaCostEstimate {
  const sizes = toSizes(rawBytes, options.fileCount);
  const txV1 = options.txV1Active ?? true;
  const chunkSize = txV1 ? SOLANA_TXV1_CHUNK_SIZE : SOLANA_LEGACY_CHUNK_SIZE;
  const inlineMax = txV1 ? SOLANA_TXV1_INLINE_MAX : SOLANA_LEGACY_INLINE_MAX;
  const includePublisherFee = options.includePublisherFee ?? true;
  const manifestBytes = options.manifestBytes ?? DEFAULT_MANIFEST_BYTES;

  let chunkCount = 0;
  let txs = 0;
  let protocol = 0;
  let sessions = 0;
  let publisher = 0;
  for (const size of sizes) {
    const payload = solanaObjectCost(size, chunkSize, inlineMax);
    const manifest = solanaObjectCost(manifestBytes, SOLANA_LEGACY_CHUNK_SIZE, SOLANA_LEGACY_INLINE_MAX);
    chunkCount += payload.chunks;
    txs += payload.txs + manifest.txs;
    protocol += payload.protocolLamports + manifest.protocolLamports;
    sessions += (payload.txs > 1 ? 1 : 0) + (manifest.txs > 1 ? 1 : 0);
    if (includePublisherFee) publisher += publisherFeeLamports(size);
  }

  const setupRent = options.includeBurnerSetup
    ? solanaRentExemptLamports(SOLANA_CODE_ACCOUNT_SPACE) +
      solanaRentExemptLamports(SOLANA_USER_INVENTORY_SPACE) +
      solanaRentExemptLamports(SOLANA_USER_STATE_SPACE)
    : 0;
  if (options.includeBurnerSetup) txs += 1;

  const networkLamports = txs * SOLANA_BASE_TX_FEE_LAMPORTS;
  const spend = networkLamports + protocol + publisher + setupRent;
  const funding =
    protocol + publisher + setupRent + solanaRentExemptLamports(0) +
    (txs + Math.ceil(txs / 10) + 2) * SOLANA_BASE_TX_FEE_LAMPORTS;

  return {
    chain: "solana",
    profile: txV1 ? "txv1" : "legacy",
    rawBytes: sizes.reduce((a, b) => a + b, 0),
    encodedBase64Bytes: sizes.reduce((sum, b) => sum + 4 * Math.ceil(b / 3), 0),
    chunkCount,
    sessionCount: sessions,
    tpuBlastBatches: Math.ceil(chunkCount / SOLANA_TPU_BLAST_BATCH_SIZE),
    totalTxCount: txs,
    networkFeeSol: networkLamports / SOLANA_LAMPORTS_PER_SOL,
    protocolFeeSol: protocol / SOLANA_LAMPORTS_PER_SOL,
    publisherFeeSol: publisher / SOLANA_LAMPORTS_PER_SOL,
    burnerSetupRentSol: setupRent / SOLANA_LAMPORTS_PER_SOL,
    estimatedTotalSol: spend / SOLANA_LAMPORTS_PER_SOL,
    fundingSol: funding / SOLANA_LAMPORTS_PER_SOL,
    estimatedSeconds: Math.max(2, Math.ceil(chunkCount / SOLANA_TPU_CHUNKS_PER_SECOND) + sizes.length * 2),
  };
}

export function weiToBnb(wei: bigint): number {
  return Number(wei) / 1e18;
}

/** Quote a BSC IQ publish with live (or default) gas price and contract fees. */
export function estimateBscIqCost(
  rawBytes: number | readonly number[],
  options: {
    gasPriceWei?: bigint;
    fileCount?: number;
    bufferPercent?: number;
    basicFeeWei?: bigint;
    linkedListFeeWei?: bigint;
  } = {},
): BscCostEstimate {
  const sizes = toSizes(rawBytes, options.fileCount);
  const gasPriceWei = options.gasPriceWei && options.gasPriceWei > 0n ? options.gasPriceWei : BSC_DEFAULT_GAS_PRICE_WEI;
  const basicFee = options.basicFeeWei ?? BSC_BASIC_FEE_WEI;
  const linkedFee = options.linkedListFeeWei ?? BSC_LINKED_LIST_FEE_WEI;
  const bufferPercent = BigInt(Math.max(10, Math.min(200, Math.round(options.bufferPercent ?? 35))));

  let encodedTotal = 0;
  let chunkCount = 0;
  let batchCount = 0;
  let protocolWei = 0n;
  let gas = 0n;
  let txs = 0;
  for (const size of sizes) {
    const encoded = 4 * Math.ceil(size / 3);
    const chunks = Math.max(1, Math.ceil(encoded / BSC_CHUNK_SIZE));
    const inline = encoded <= BSC_DIRECT_METADATA_MAX_BYTES;
    const batches = inline ? 0 : Math.ceil(chunks / BSC_CHUNKS_PER_BATCH);
    encodedTotal += encoded;
    chunkCount += chunks;
    batchCount += batches;
    protocolWei += (inline ? basicFee : linkedFee) + basicFee;
    gas +=
      BigInt(batches) * EVM_BASE_TX_GAS +
      (BigInt(inline ? 0 : encoded) * BSC_GAS_PER_PAYLOAD_BYTE_MILLI) / 1000n +
      BSC_FINALIZE_GAS_PER_FILE;
    txs += batches + 4;
  }

  const gasFeeWei = gas * gasPriceWei;
  const bufferedGasWei = (gasFeeWei * (100n + bufferPercent) + 99n) / 100n;
  const recommendedWei = protocolWei + bufferedGasWei + EVM_BASE_TX_GAS * gasPriceWei * 2n;
  const largest = Math.max(...sizes);

  return {
    chain: "bsc",
    rawBytes: sizes.reduce((a, b) => a + b, 0),
    encodedBase64Bytes: encodedTotal,
    chunkCount,
    batchCount,
    totalTxCount: txs,
    gasPriceWei,
    totalGas: gas,
    protocolFeeBnb: weiToBnb(protocolWei),
    estimatedGasFeeBnb: weiToBnb(gasFeeWei),
    estimatedTotalBnb: weiToBnb(protocolWei + gasFeeWei),
    recommendedFundingBnb: weiToBnb(recommendedWei),
    estimatedSeconds: Math.max(4, Math.ceil(txs * BSC_SECONDS_PER_TX)),
    largestFileBytes: largest,
    exceedsRecommended: largest > BSC_RECOMMENDED_MAX_FILE_BYTES,
    exceedsGatewayLimit: largest > BSC_GATEWAY_MAX_FILE_BYTES,
  };
}

export function formatGwei(wei: bigint): string {
  const gwei = Number(wei) / 1e9;
  if (gwei >= 1) return `${gwei.toFixed(2)} Gwei`;
  return `${Number(gwei.toFixed(4))} Gwei`;
}
