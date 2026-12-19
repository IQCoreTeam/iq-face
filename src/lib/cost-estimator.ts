import type { ChainId, ModelFormat, QuantTag } from "../types.ts";
import { inferFormatFromFilename, inferQuantFromFilename } from "./grouping.ts";

// Solana IQ txv1 constants (SIMD-0296 / SIMD-0385 + forevermagnet/upload-fee.ts)
export const SOLANA_TXV1_CHUNK_SIZE = 3_600; // Base64 chars per txv1 chunk (4 KB tx limit)
export const SOLANA_TPU_BLAST_BATCH_SIZE = 50;
export const SOLANA_LAMPORTS_PER_SOL = 1_000_000_000;
export const SOLANA_BASE_TX_FEE_LAMPORTS = 5_000;
export const SOLANA_SESSION_PROTOCOL_FEE_LAMPORTS = 5_000_000; // 0.005 SOL per session finalize
export const SOLANA_INLINE_PROTOCOL_FEE_LAMPORTS = 1_000_000; // 0.001 SOL inline manifest
export const SOLANA_BURNER_SETUP_RENT_LAMPORTS = 14_500_000; // ~0.0145 SOL one-time IQ account rent
export const SOLANA_SESSION_RENT_LAMPORTS = 1_540_000; // ~0.00154 SOL per session PDA
export const SOLANA_MAX_CHUNKS_PER_SESSION = 1_024;
export const SOLANA_TPU_CHUNKS_PER_SECOND = 180;

// BSC IQ constants (matches @iqlabs-official/ethereum-sdk@0.4.5 & forevermagnet/bsc-config.ts)
export const BSC_CHUNK_SIZE = 850;
export const BSC_MAX_BATCH_PAYLOAD_BYTES = 80 * 1024;
export const BSC_DIRECT_METADATA_MAX_BYTES = 700;
export const BSC_BASIC_FEE_WEI = 500_000_000_000_000n; // 0.0005 BNB
export const BSC_LINKED_LIST_FEE_WEI = 1_500_000_000_000_000n; // 0.0015 BNB
export const BSC_DEFAULT_GAS_PRICE_WEI = 100_000_000n; // 0.1 Gwei
export const EIP7623_CALLDATA_GAS_PER_BYTE = 40n;
export const EVM_BASE_TX_GAS = 21_000n;
export const BSC_SEND_CODE_OVERHEAD_GAS = 65_000n;
export const BSC_FINALIZE_TX_GAS = 260_000n;
export const BSC_POINTER_BUMP_GAS = 90_000n;

export interface DetectedFileSpec {
  readonly name: string;
  readonly bytes: number;
  readonly format: ModelFormat | "JSON" | "Binary";
  readonly quant: QuantTag | "N/A";
}

export interface SolanaCostEstimate {
  readonly chain: "solana";
  readonly rawBytes: number;
  readonly encodedBase64Bytes: number;
  readonly chunkCount: number;
  readonly sessionCount: number;
  readonly tpuBlastBatches: number;
  readonly totalTxCount: number;
  readonly networkFeeSol: number;
  readonly protocolFeeSol: number;
  readonly burnerSetupRentSol: number;
  readonly estimatedTotalSol: number;
  readonly estimatedSeconds: number;
}

export interface BscCostEstimate {
  readonly chain: "bsc";
  readonly rawBytes: number;
  readonly encodedBase64Bytes: number;
  readonly chunkCount: number;
  readonly batchCount: number;
  readonly totalTxCount: number;
  readonly protocolFeeBnb: number;
  readonly estimatedGasFeeBnb: number;
  readonly recommendedFundingBnb: number;
  readonly estimatedSeconds: number;
}

export function detectFileSpec(name: string, bytes: number): DetectedFileSpec {
  const lower = name.toLowerCase();
  if (lower.endsWith(".gguf")) {
    return { name, bytes, format: "GGUF", quant: inferQuantFromFilename(name) };
  }
  if (lower.endsWith(".onnx") || lower.endsWith(".onnx_data")) {
    return { name, bytes, format: "ONNX", quant: inferQuantFromFilename(name) };
  }
  if (lower.endsWith(".safetensors")) {
    return { name, bytes, format: "Safetensors", quant: inferQuantFromFilename(name) };
  }
  if (lower.endsWith(".json") || lower.endsWith(".txt")) {
    return { name, bytes, format: "JSON", quant: "N/A" };
  }
  return { name, bytes, format: "Binary", quant: "N/A" };
}

export function detectPrimaryRepoFormat(files: readonly { name: string }[]): {
  readonly format: ModelFormat;
  readonly quant: QuantTag;
} {
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".gguf") || lower.endsWith(".onnx") || lower.endsWith(".onnx_data") || lower.endsWith(".safetensors")) {
      return {
        format: inferFormatFromFilename(file.name),
        quant: inferQuantFromFilename(file.name),
      };
    }
  }
  return { format: "ONNX", quant: "INT8" };
}

export function estimateSolanaIqCost(
  rawBytes: number,
  options: { includeBurnerSetup?: boolean; fileCount?: number } = {},
): SolanaCostEstimate {
  const safeBytes = Math.max(1, Math.round(rawBytes));
  const fileCount = Math.max(1, Math.round(options.fileCount ?? 1));
  const encodedBase64Bytes = 4 * Math.ceil(safeBytes / 3);
  const chunkCount = Math.max(1, Math.ceil(encodedBase64Bytes / SOLANA_TXV1_CHUNK_SIZE));
  const sessionCount = Math.max(fileCount, Math.ceil(chunkCount / SOLANA_MAX_CHUNKS_PER_SESSION));
  const tpuBlastBatches = Math.ceil(chunkCount / SOLANA_TPU_BLAST_BATCH_SIZE);

  // Each chunk is 1 txv1 post_chunk + session create + finalize + v7 manifest per file
  const totalTxCount = chunkCount + sessionCount * 2 + fileCount;
  const networkFeeLamports = totalTxCount * SOLANA_BASE_TX_FEE_LAMPORTS;
  const protocolFeeLamports =
    sessionCount * (SOLANA_SESSION_PROTOCOL_FEE_LAMPORTS + SOLANA_SESSION_RENT_LAMPORTS) +
    fileCount * SOLANA_INLINE_PROTOCOL_FEE_LAMPORTS;
  const burnerSetupRentLamports = options.includeBurnerSetup ? SOLANA_BURNER_SETUP_RENT_LAMPORTS : 0;

  const totalLamports = networkFeeLamports + protocolFeeLamports + burnerSetupRentLamports;
  const estimatedSeconds = Math.max(2, Math.ceil(chunkCount / SOLANA_TPU_CHUNKS_PER_SECOND) + fileCount * 2);

  return {
    chain: "solana",
    rawBytes: safeBytes,
    encodedBase64Bytes,
    chunkCount,
    sessionCount,
    tpuBlastBatches,
    totalTxCount,
    networkFeeSol: networkFeeLamports / SOLANA_LAMPORTS_PER_SOL,
    protocolFeeSol: protocolFeeLamports / SOLANA_LAMPORTS_PER_SOL,
    burnerSetupRentSol: burnerSetupRentLamports / SOLANA_LAMPORTS_PER_SOL,
    estimatedTotalSol: totalLamports / SOLANA_LAMPORTS_PER_SOL,
    estimatedSeconds,
  };
}

export function estimateBscIqCost(
  rawBytes: number,
  options: { gasPriceWei?: bigint; fileCount?: number; bufferPercent?: number } = {},
): BscCostEstimate {
  const safeBytes = Math.max(1, Math.round(rawBytes));
  const fileCount = Math.max(1, Math.round(options.fileCount ?? 1));
  const gasPriceWei = options.gasPriceWei && options.gasPriceWei > 0n
    ? options.gasPriceWei
    : BSC_DEFAULT_GAS_PRICE_WEI;
  const bufferPercent = BigInt(Math.max(10, Math.min(200, Math.round(options.bufferPercent ?? 35))));

  const encodedBase64Bytes = 4 * Math.ceil(safeBytes / 3);
  const chunkCount = Math.max(1, Math.ceil(encodedBase64Bytes / BSC_CHUNK_SIZE));
  const chunksPerBatch = Math.max(1, Math.floor(BSC_MAX_BATCH_PAYLOAD_BYTES / BSC_CHUNK_SIZE));
  const batchCount = encodedBase64Bytes <= BSC_DIRECT_METADATA_MAX_BYTES
    ? 0
    : Math.ceil(chunkCount / chunksPerBatch);

  const payloadProtocolFeeWei = batchCount === 0 ? BSC_BASIC_FEE_WEI : BSC_LINKED_LIST_FEE_WEI;
  const manifestProtocolFeeWei = BSC_BASIC_FEE_WEI * BigInt(fileCount);
  const protocolFeeWei = payloadProtocolFeeWei + manifestProtocolFeeWei;

  const abiEncodedBytes = (BigInt(encodedBase64Bytes) * 112n + 99n) / 100n + 512n;
  const calldataGas = abiEncodedBytes * EIP7623_CALLDATA_GAS_PER_BYTE + BigInt(fileCount * 700) * EIP7623_CALLDATA_GAS_PER_BYTE;
  const executionGas =
    BigInt(batchCount) * (EVM_BASE_TX_GAS + BSC_SEND_CODE_OVERHEAD_GAS) +
    (BSC_FINALIZE_TX_GAS + BSC_POINTER_BUMP_GAS) * BigInt(fileCount * 2);

  const totalGasUnits = calldataGas + executionGas;
  const estimatedGasFeeWei = totalGasUnits * gasPriceWei;
  const bufferedGasWei = (estimatedGasFeeWei * (100n + bufferPercent) + 99n) / 100n;
  const recommendedWei = protocolFeeWei + bufferedGasWei + EVM_BASE_TX_GAS * gasPriceWei * 2n;

  const toBnb = (wei: bigint) => Number(wei) / 1e18;
  const totalTxCount = batchCount + fileCount * 4;
  // BSC block time ~0.75s - 3s; batched sequential txs ~1.5s/tx
  const estimatedSeconds = Math.max(4, Math.ceil(totalTxCount * 1.5));

  return {
    chain: "bsc",
    rawBytes: safeBytes,
    encodedBase64Bytes,
    chunkCount,
    batchCount,
    totalTxCount,
    protocolFeeBnb: toBnb(protocolFeeWei),
    estimatedGasFeeBnb: toBnb(estimatedGasFeeWei),
    recommendedFundingBnb: toBnb(recommendedWei),
    estimatedSeconds,
  };
}

export function buildPreviewManifestJson(input: {
  readonly repoId: string;
  readonly filename: string;
  readonly bytes: number;
  readonly chain: ChainId;
  readonly task: string;
  readonly quant: string;
  readonly summary: string;
}): string {
  const base: Record<string, unknown> = {
    version: 7,
    ...(input.chain === "bsc" ? { kind: "forever-magnet", chain: "bsc" } : {}),
    name: input.filename,
    bytes: input.bytes,
    mime: "application/octet-stream",
    sha256: "<computed-on-inscribe-sha256>",
    ...(input.chain === "bsc"
      ? { sourceTxHash: "0x<iq-ethereum-sdk-payload-tx>" }
      : { sourceSig: "<iq-txv1-payload-session-sig>" }),
    category: "models",
    repo: input.repoId,
    task: input.task,
    quant: input.quant,
    summary: input.summary || `Inscribed ${input.repoId} weights on ${input.chain === "bsc" ? "BSC" : "Solana"} via IQ Hub`,
    url: "https://weights.sol.site",
  };
  return JSON.stringify(base, null, 2);
}
