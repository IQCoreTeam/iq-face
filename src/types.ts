export type ChainId = "solana" | "bsc";
export type ChainFilter = "all" | ChainId;

export type TaskId =
  | "text-generation"
  | "vision"
  | "text-to-image"
  | "image-upscaling"
  | "text-to-speech"
  | "speech-to-text"
  | "text-to-music";

export type ModelFormat = "GGUF" | "ONNX" | "Safetensors";
export type QuantTag = "Q4_K_M" | "INT8" | "Q4" | "Q8" | "FP16";
export type TopNavSection = "models" | "datasets" | "spaces";
export type RepoTab = "card" | "files" | "proof";
export type SortOption = "trending" | "recent" | "largest" | "smallest" | "files";
export type SidebarTab = "main" | "tasks" | "libraries" | "chains" | "licenses";
export type RuntimeAppId = "weights.sol" | "Forever Magnet" | "llama.cpp" | "ONNX Runtime";

export interface ModelFileEntry {
  readonly id: string;
  readonly filename: string;
  readonly role: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly sourceSig: string;
  readonly manifestSig?: string;
  readonly infoHash?: string;
  readonly chain: ChainId;
  readonly mime: string;
  readonly blockTime: number | null;
  readonly signer?: string;
  readonly hasTorrentSeed: boolean;
  readonly fromLiveBoard?: boolean;
}

export interface ModelRepo {
  readonly id: string;
  readonly org: string;
  readonly name: string;
  readonly repoId: string;
  readonly task: TaskId;
  readonly taskLabel: string;
  readonly format: ModelFormat;
  readonly quant: QuantTag;
  readonly paramCountMillions: number;
  readonly paramLabel: string;
  readonly chain: ChainId;
  readonly license: string;
  readonly summary: string;
  readonly architecture: string;
  readonly runtimeEngine: string;
  readonly browserRunnable: boolean;
  readonly weightsDeepLink?: string;
  readonly deviceTier: "phone-desktop" | "desktop-recommended";
  readonly verified: boolean;
  readonly likes: number;
  readonly apps: readonly RuntimeAppId[];
  readonly tags: readonly string[];
  readonly files: readonly ModelFileEntry[];
  readonly totalBytes: number;
  readonly updatedAt: number | null;
  readonly primaryManifestSig?: string;
  readonly primarySourceSig: string;
  readonly signer?: string;
  readonly origin: "verified" | "live-community";
  readonly modelCardNotes: readonly string[];
}

export interface RawBoardArchiveRow {
  readonly chain: ChainId;
  readonly manifestSig: string;
  readonly sourceSig: string;
  readonly name: string;
  readonly bytes: number;
  readonly mime: string;
  readonly sha256: string;
  readonly infoHash?: string;
  readonly category?: string;
  readonly summary?: string;
  readonly url?: string;
  readonly blockTime: number | null;
  readonly signer?: string;
  readonly hasPieces: boolean;
}

export interface OnChainDataset {
  readonly id: string;
  readonly org: string;
  readonly name: string;
  readonly repoId: string;
  readonly category: string;
  readonly chain: ChainId;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly summary: string;
  readonly sourceSig: string;
  readonly manifestSig?: string;
  readonly sha256: string;
  readonly verified: boolean;
  readonly license: string;
}

export interface OnChainSpace {
  readonly id: string;
  readonly org: string;
  readonly name: string;
  readonly title: string;
  readonly tagline: string;
  readonly description: string;
  readonly url: string;
  readonly repoUrl?: string;
  readonly runtime: string;
  readonly chainLabel: string;
  readonly status: "Running on IQ" | "Live Infrastructure";
  readonly accentColor: string;
  readonly badgeEmoji: string;
  readonly highlights: readonly string[];
}

export interface CatalogFilterState {
  readonly query: string;
  readonly task: TaskId | null;
  readonly format: ModelFormat | null;
  readonly quant: QuantTag | null;
  readonly chain: ChainFilter;
  readonly app: RuntimeAppId | null;
  readonly license: string | null;
  readonly browserRunnableOnly: boolean;
  readonly weightsReadyOnly: boolean;
  readonly verifiedOnly: boolean;
  readonly maxParamsMillions: number;
  readonly sort: SortOption;
}

export interface LiveSyncStatus {
  readonly state: "syncing" | "live" | "fallback";
  readonly gatewayUrl: string;
  readonly solanaRowCount: number;
  readonly bscRowCount: number;
  readonly lastSyncedAt: number | null;
  readonly message: string;
}
