import { useEffect, useId, useMemo, useRef, useState } from "react";
import { TASK_METADATA, TASK_ORDER } from "../data/verified-catalog.ts";
import {
  BSC_DEFAULT_GAS_PRICE_WEI,
  detectFileSpec,
  detectPrimaryRepoFormat,
  estimateBscIqCost,
  estimateSolanaIqCost,
  formatGwei,
  guessMime,
  SOLANA_LAMPORTS_PER_SOL,
  weiToBnb,
} from "../lib/cost-estimator.ts";
import {
  BSC_IQ_CONTRACT,
  buildInscribeHandoffUrl,
  formatBytes,
  shortHash,
  SOLANA_BOARD_PDA,
} from "../lib/links.ts";
import {
  fetchBnbBalanceWei,
  fetchBscLiveFees,
  fetchSolanaLiveContext,
  fetchSolBalanceLamports,
  type BscLiveFees,
  type SolanaLiveContext,
} from "../lib/live-quotes.ts";
import {
  buildV7ManifestDraft,
  hashBlob,
  manifestDraftsJson,
  validateRepoPart,
} from "../lib/manifest.ts";
import {
  connectEvmWallet,
  describeWalletError,
  getBrowserEvmRegistry,
  getBrowserSolanaRegistry,
  type ConnectedEvmWallet,
  type ConnectedSolanaWallet,
  type EvmWalletOption,
  type WalletOption,
} from "../lib/wallets.ts";
import type { ChainId, TaskId } from "../types.ts";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "./Icons.tsx";
import { useCopyState, useToast } from "./Toast.tsx";

interface NewModelModalProps {
  readonly open: boolean;
  readonly initialChain: ChainId;
  readonly initialRepoName?: string;
  readonly onClose: () => void;
}

interface DraftFile {
  readonly id: string;
  readonly name: string;
  readonly bytes: number;
  readonly mime: string;
  readonly real: boolean;
  readonly sha256: string | null;
  readonly hashProgress: number | null;
  readonly hashError: string | null;
}

const SIZE_PRESETS: readonly {
  readonly label: string;
  readonly task: TaskId;
  readonly files: readonly { name: string; bytes: number }[];
}[] = [
  {
    label: "16 MiB ONNX (INT8)",
    task: "image-upscaling",
    files: [{ name: "upscaler-x4-int8.onnx", bytes: 16 * 1024 * 1024 }],
  },
  {
    label: "50 MiB ONNX (INT8)",
    task: "text-to-speech",
    files: [{ name: "voice-model-int8.onnx", bytes: 50 * 1024 * 1024 }],
  },
  {
    label: "220 MiB GGUF (Q4_K_M)",
    task: "text-generation",
    files: [{ name: "edge-llm-350m.Q4_K_M.gguf", bytes: 220 * 1024 * 1024 }],
  },
];

function presetToDrafts(items: readonly { name: string; bytes: number }[]): DraftFile[] {
  return items.map((item, idx) => ({
    id: `preset-${idx}-${item.name}`,
    name: item.name,
    bytes: item.bytes,
    mime: guessMime(item.name),
    real: false,
    sha256: null,
    hashProgress: null,
    hashError: null,
  }));
}

export function NewModelModal({
  open,
  initialChain,
  initialRepoName,
  onClose,
}: NewModelModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hashAbortRef = useRef<AbortController | null>(null);
  const titleId = useId();
  const { notify } = useToast();
  const { copiedKey, copy } = useCopyState();

  const [owner, setOwner] = useState("community");
  const [modelName, setModelName] = useState("my-model");
  const [task, setTask] = useState<TaskId>("text-generation");
  const [license, setLicense] = useState("Apache-2.0");
  const [chain, setChain] = useState<ChainId>(initialChain);
  const [includeBurnerSetup, setIncludeBurnerSetup] = useState(true);
  const [files, setFiles] = useState<readonly DraftFile[]>(() => presetToDrafts(SIZE_PRESETS[0]!.files));
  const [dragging, setDragging] = useState(false);

  // Live RPC fee context
  const [solRpc, setSolRpc] = useState<SolanaLiveContext | null>(null);
  const [bscRpc, setBscRpc] = useState<BscLiveFees | null>(null);

  // Wallet discovery & connection (no transactions signed here)
  const [solOptions, setSolOptions] = useState<readonly WalletOption[]>([]);
  const [evmOptions, setEvmOptions] = useState<readonly EvmWalletOption[]>([]);
  const [solWallet, setSolWallet] = useState<ConnectedSolanaWallet | null>(null);
  const [evmWallet, setEvmWallet] = useState<ConnectedEvmWallet | null>(null);
  const [solBalanceSol, setSolBalanceSol] = useState<number | null>(null);
  const [bnbBalance, setBnbBalance] = useState<number | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  useEffect(() => {
    setChain(initialChain);
  }, [initialChain]);

  useEffect(() => {
    if (!initialRepoName) return;
    const parts = initialRepoName.split("/");
    if (parts.length === 2) {
      setOwner(parts[0]!);
      setModelName(parts[1]!);
    } else {
      setModelName(initialRepoName);
    }
  }, [initialRepoName]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Discover Solana (Wallet Standard + injected) and EVM (EIP-6963 + window.ethereum) wallets while open.
  useEffect(() => {
    if (!open) return;
    const solReg = getBrowserSolanaRegistry();
    const evmReg = getBrowserEvmRegistry();
    const syncSol = () => {
      if (!solReg) return;
      setSolOptions(solReg.discover().map(({ id, name, icon, kind }) => ({ id, name, icon, kind })));
    };
    const syncEvm = () => {
      if (!evmReg) return;
      setEvmOptions(evmReg.discover());
    };
    syncSol();
    syncEvm();
    const unsubSol = solReg?.subscribe(syncSol);
    const unsubEvm = evmReg?.subscribe(syncEvm);
    return () => {
      unsubSol?.();
      unsubEvm?.();
    };
  }, [open]);

  // Fetch live Solana txv1 gate and live BSC gas price / contract fees when modal opens.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchSolanaLiveContext({ signal: controller.signal })
      .then((ctx) => {
        if (!controller.signal.aborted) setSolRpc(ctx);
      })
      .catch(() => {});
    void fetchBscLiveFees({ signal: controller.signal })
      .then((fees) => {
        if (!controller.signal.aborted) setBscRpc(fees);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open]);

  useEffect(() => () => hashAbortRef.current?.abort(), []);

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    hashAbortRef.current?.abort();
    const controller = new AbortController();
    hashAbortRef.current = controller;

    const picked = Array.from(fileList);
    const initialDrafts: DraftFile[] = picked.map((f, idx) => ({
      id: `local-${Date.now()}-${idx}-${f.name}`,
      name: f.name,
      bytes: Math.max(1, f.size),
      mime: guessMime(f.name, f.type),
      real: true,
      sha256: null,
      hashProgress: 0,
      hashError: null,
    }));
    setFiles(initialDrafts);

    void (async () => {
      for (let i = 0; i < picked.length; i++) {
        if (controller.signal.aborted) return;
        const file = picked[i]!;
        const id = initialDrafts[i]!.id;
        try {
          const digest = await hashBlob(
            file,
            (loaded, total) => {
              const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 100;
              setFiles((prev) => prev.map((entry) => (entry.id === id ? { ...entry, hashProgress: pct } : entry)));
            },
            controller.signal,
          );
          if (controller.signal.aborted) return;
          setFiles((prev) =>
            prev.map((entry) =>
              entry.id === id ? { ...entry, sha256: digest, hashProgress: null, hashError: null } : entry,
            ),
          );
        } catch (error) {
          if (controller.signal.aborted) return;
          const message = error instanceof Error ? error.message : "Could not hash file.";
          setFiles((prev) =>
            prev.map((entry) => (entry.id === id ? { ...entry, hashProgress: null, hashError: message } : entry)),
          );
        }
      }
    })();
  };

  const handleConnectSolana = async (walletId: string) => {
    const reg = getBrowserSolanaRegistry();
    const target = reg?.discover().find((w) => w.id === walletId);
    if (!target) return;
    setConnectingId(walletId);
    setWalletError(null);
    try {
      const connected = await target.connect();
      setSolWallet(connected);
      setSolBalanceSol(null);
      notify(`Connected ${connected.name} (${shortHash(connected.address, 4, 4)})`);
      void fetchSolBalanceLamports(connected.address)
        .then((lamports) => setSolBalanceSol(lamports / SOLANA_LAMPORTS_PER_SOL))
        .catch(() => {});
    } catch (error) {
      setWalletError(describeWalletError(error));
    } finally {
      setConnectingId(null);
    }
  };

  const handleConnectEvm = async (option: EvmWalletOption) => {
    setConnectingId(option.id);
    setWalletError(null);
    try {
      const connected = await connectEvmWallet(option);
      setEvmWallet(connected);
      setBnbBalance(null);
      notify(`Connected ${connected.name} on BSC (${shortHash(connected.address, 6, 4)})`);
      void fetchBnbBalanceWei(connected.address)
        .then((wei) => setBnbBalance(weiToBnb(wei)))
        .catch(() => {});
    } catch (error) {
      setWalletError(describeWalletError(error));
    } finally {
      setConnectingId(null);
    }
  };

  const ownerError = validateRepoPart(owner, "Owner");
  const nameError = validateRepoPart(modelName, "Model name");
  const cleanRepoId = `${owner.trim() || "community"}/${modelName.trim() || "my-model"}`;

  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const detectedSpecs = useMemo(() => files.map((f) => detectFileSpec(f.name, f.bytes)), [files]);
  const primaryDetected = useMemo(() => detectPrimaryRepoFormat(files), [files]);

  const solCost = useMemo(
    () =>
      estimateSolanaIqCost(
        files.map((f) => f.bytes),
        {
          includeBurnerSetup,
          txV1Active: solRpc ? solRpc.txV1Active : true,
        },
      ),
    [files, includeBurnerSetup, solRpc],
  );

  const bscCost = useMemo(
    () =>
      estimateBscIqCost(
        files.map((f) => f.bytes),
        bscRpc
          ? {
              gasPriceWei: bscRpc.gasPriceWei,
              basicFeeWei: bscRpc.basicFeeWei,
              linkedListFeeWei: bscRpc.linkedListFeeWei,
            }
          : {},
      ),
    [files, bscRpc],
  );

  const hashedRealFiles = useMemo(
    () => files.filter((f) => f.real && f.sha256 !== null),
    [files],
  );
  const hashingInProgress = files.some((f) => f.hashProgress !== null);
  const hasRealFiles = files.some((f) => f.real);

  const manifestJson = useMemo(() => {
    if (hashedRealFiles.length === 0) return null;
    const drafts = hashedRealFiles.map((f) =>
      buildV7ManifestDraft({
        file: { name: f.name, bytes: f.bytes, mime: f.mime, sha256: f.sha256! },
        chain,
        repoId: cleanRepoId,
        task,
        quant: primaryDetected?.quant,
        license,
      }),
    );
    return manifestDraftsJson(drafts);
  }, [hashedRealFiles, chain, cleanRepoId, task, primaryDetected, license]);

  const downloadManifest = () => {
    if (!manifestJson) return;
    const blob = new Blob([manifestJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${modelName.trim() || "model"}-iq-v7-manifest.json`;
    document.body.append(link);
    try {
      link.click();
      notify("Downloaded v7 manifest JSON");
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  };

  const activeWallet = chain === "solana" ? solWallet : evmWallet;
  const activeWalletBalance = chain === "solana" ? solBalanceSol : bnbBalance;
  const requiredFunds = chain === "solana" ? solCost.fundingSol : bscCost.recommendedFundingBnb;
  const balanceShortfall =
    activeWalletBalance !== null && activeWalletBalance < requiredFunds;

  return (
    <dialog
      ref={dialogRef}
      className="new-model-dialog"
      aria-labelledby={titleId}
      onClose={() => {
        hashAbortRef.current?.abort();
        setWalletError(null);
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close();
      }}
    >
      <div className="dialog-shell">
        <div className="dialog-header">
          <div>
            <h1 id={titleId} className="dialog-title">
              Prepare an on-chain model repository
            </h1>
            <p className="dialog-subtitle">
              Hash local weights with Web Crypto, quote live Solana or BSC inscription fees, and connect a wallet.
            </p>
          </div>
          <button
            type="button"
            className="dialog-close-btn"
            aria-label="Close modal"
            onClick={() => dialogRef.current?.close()}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="dialog-body">
          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Owner / Organization</span>
              <input
                type="text"
                className={`form-input mono-text${ownerError ? " is-invalid" : ""}`}
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="your-org"
              />
              {ownerError && <span className="form-error">{ownerError}</span>}
            </label>

            <label className="form-field">
              <span className="form-label">Model Name</span>
              <input
                type="text"
                className={`form-input mono-text${nameError ? " is-invalid" : ""}`}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="model-name"
              />
              {nameError && <span className="form-error">{nameError}</span>}
            </label>

            <label className="form-field">
              <span className="form-label">Pipeline Task</span>
              <select
                className="form-input"
                value={task}
                onChange={(e) => setTask(e.target.value as TaskId)}
              >
                {TASK_ORDER.map((taskId) => (
                  <option key={taskId} value={taskId}>
                    {TASK_METADATA[taskId].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span className="form-label">License</span>
              <select
                className="form-input"
                value={license}
                onChange={(e) => setLicense(e.target.value)}
              >
                <option value="Apache-2.0">Apache-2.0</option>
                <option value="MIT">MIT</option>
                <option value="LFM-1.0">LFM-1.0</option>
                <option value="CC-BY-4.0">CC-BY-4.0</option>
                <option value="OpenRAIL++">OpenRAIL++</option>
              </select>
            </label>
          </div>

          <div className="chain-picker-section">
            <span className="form-label">Target Chain</span>
            <div className="chain-choice-grid" role="radiogroup" aria-label="Target blockchain">
              <button
                type="button"
                role="radio"
                aria-checked={chain === "solana"}
                className={`chain-choice-card${chain === "solana" ? " is-selected" : ""}`}
                onClick={() => {
                  setChain("solana");
                  setWalletError(null);
                }}
              >
                <div className="chain-choice-head">
                  <span className="chain-dot chain-dot-solana" aria-hidden="true" />
                  <strong>Solana IQ</strong>
                  <span className="chain-choice-tag">
                    {solRpc ? (solRpc.txV1Active ? "txv1 4KB live" : "legacy 850B") : "txv1 4KB"}
                  </span>
                </div>
                <p>
                  3,600 B chunks over /tpu/blast. Indexed on PDA{" "}
                  <code className="inline-mono">{SOLANA_BOARD_PDA.slice(0, 8)}...</code>
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={chain === "bsc"}
                className={`chain-choice-card${chain === "bsc" ? " is-selected" : ""}`}
                onClick={() => {
                  setChain("bsc");
                  setWalletError(null);
                }}
              >
                <div className="chain-choice-head">
                  <span className="chain-dot chain-dot-bsc" aria-hidden="true" />
                  <strong>BSC IQ</strong>
                  <span className="chain-choice-tag">
                    {formatGwei(bscRpc?.gasPriceWei ?? BSC_DEFAULT_GAS_PRICE_WEI)}
                  </span>
                </div>
                <p>
                  80 KiB calldata batches to{" "}
                  <code className="inline-mono">{BSC_IQ_CONTRACT.slice(0, 10)}...</code> (best for files up to 25 MiB).
                </p>
              </button>
            </div>
          </div>

          <div
            className={`dropzone-box${dragging ? " is-dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFilesSelected(e.dataTransfer.files);
            }}
          >
            <p className="dropzone-title">
              Drop <code className="inline-mono">.gguf</code>,{" "}
              <code className="inline-mono">.onnx</code>,{" "}
              <code className="inline-mono">.safetensors</code>, or tokenizer files to hash locally with Web Crypto
            </p>
            <div className="dropzone-actions">
              <label className="btn-secondary btn-sm file-picker-label">
                <span>Choose local files</span>
                <input
                  type="file"
                  multiple
                  accept=".gguf,.onnx,.onnx_data,.safetensors,.json,.txt,.bin"
                  className="sr-only"
                  onChange={(e) => handleFilesSelected(e.target.files)}
                />
              </label>

              <span className="dropzone-or">or quote size:</span>
              {SIZE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="preset-chip"
                  onClick={() => {
                    hashAbortRef.current?.abort();
                    setFiles(presetToDrafts(preset.files));
                    setTask(preset.task);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="detected-files-box">
            <div className="detected-files-head">
              <span>
                {hasRealFiles ? "Local Files" : "Size Simulation"} ({files.length}) ·{" "}
                <strong className="mono-text">{formatBytes(totalBytes)}</strong>
              </span>
              {primaryDetected && (
                <span className="detected-summary-pill mono-text">
                  {primaryDetected.format} / {primaryDetected.quant}
                </span>
              )}
            </div>
            <ul className="detected-files-list">
              {files.map((file, idx) => {
                const spec = detectedSpecs[idx]!;
                return (
                  <li key={file.id} className="detected-file-row">
                    <div className="detected-file-main">
                      <span className="detected-file-left">
                        <FileIcon size={13} />
                        <span className="mono-text">{file.name}</span>
                      </span>
                      <span className="detected-file-right mono-text">
                        <span className="file-role-tag">{spec.format}</span>
                        {spec.quant !== "N/A" && <span className="file-role-tag">{spec.quant}</span>}
                        <span>{formatBytes(file.bytes)}</span>
                      </span>
                    </div>
                    {file.real && (
                      <div className="detected-file-hash mono-text">
                        {file.hashError ? (
                          <span className="form-error">{file.hashError}</span>
                        ) : file.hashProgress !== null ? (
                          <span>Hashing SHA-256... {file.hashProgress}%</span>
                        ) : file.sha256 ? (
                          <span>sha256: {file.sha256}</span>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {chain === "bsc" && bscCost.exceedsGatewayLimit && (
            <div className="bsc-size-warning is-danger">
              <strong>Exceeds BSC gateway limit (96 MiB/file):</strong> Largest file is{" "}
              {formatBytes(bscCost.largestFileBytes)}. The IQ Gateway currently caps single-file BSC reads at 96 MiB.
              Use Solana IQ for large weights.
            </div>
          )}

          {chain === "bsc" && !bscCost.exceedsGatewayLimit && bscCost.exceedsRecommended && (
            <div className="bsc-size-warning">
              <strong>Recommend Solana above 25 MiB:</strong> Under BSC&apos;s EIP-7623 calldata floor (even at live{" "}
              {formatGwei(bscCost.gasPriceWei)}), multi-100 MB weights cost roughly 3.75x to 15x more than Solana and
              take longer to read cold. Keep BSC for small models, adapters, tokenizers, and repo manifests.
            </div>
          )}

          <div className="cost-calculator-card">
            <div className="cost-card-head">
              <div>
                <h2>Cost Estimate ({chain === "solana" ? "Solana IQ" : "BSC IQ"})</h2>
                <span className="cost-rpc-note mono-text">
                  {chain === "solana"
                    ? solRpc
                      ? `Live RPC: ${solRpc.txV1Active ? "txv1 active" : "legacy 850B"}${solRpc.slot ? ` · slot ${solRpc.slot.toLocaleString("en-US")}` : ""}`
                      : "Default txv1 4KB profile"
                    : bscRpc
                      ? `Live BSC RPC: ${formatGwei(bscRpc.gasPriceWei)} · contract fees verified`
                      : `Default ${formatGwei(BSC_DEFAULT_GAS_PRICE_WEI)} EIP-7623 floor`}
                </span>
              </div>
              {chain === "solana" && (
                <label className="cost-checkbox-label">
                  <input
                    type="checkbox"
                    checked={includeBurnerSetup}
                    onChange={(e) => setIncludeBurnerSetup(e.target.checked)}
                  />
                  <span>First-time burner rent</span>
                </label>
              )}
            </div>

            {chain === "solana" ? (
              <div className="cost-breakdown-grid">
                <div className="cost-row">
                  <span>Base64 Payload / Chunks ({solCost.profile})</span>
                  <strong className="mono-text">
                    {formatBytes(solCost.encodedBase64Bytes)} / {solCost.chunkCount.toLocaleString("en-US")} chunks
                  </strong>
                </div>
                <div className="cost-row">
                  <span>TPU Blast Batches (50 txs/batch)</span>
                  <strong className="mono-text">
                    {solCost.tpuBlastBatches.toLocaleString("en-US")} batches ({solCost.totalTxCount.toLocaleString("en-US")} txs)
                  </strong>
                </div>
                <div className="cost-row">
                  <span>Solana Network Fees (5,000 lamports/tx)</span>
                  <strong className="mono-text">{solCost.networkFeeSol.toFixed(5)} SOL</strong>
                </div>
                <div className="cost-row">
                  <span>IQ Protocol + Session Rent</span>
                  <strong className="mono-text">{solCost.protocolFeeSol.toFixed(5)} SOL</strong>
                </div>
                <div className="cost-row">
                  <span>Upload Service Fee (0.005 SOL/MiB)</span>
                  <strong className="mono-text">{solCost.publisherFeeSol.toFixed(5)} SOL</strong>
                </div>
                {includeBurnerSetup && (
                  <div className="cost-row">
                    <span>One-Time IQ Account Rent</span>
                    <strong className="mono-text">{solCost.burnerSetupRentSol.toFixed(5)} SOL</strong>
                  </div>
                )}
                <div className="cost-row cost-row-total">
                  <span>Estimated Burner Funding (~{solCost.estimatedSeconds}s)</span>
                  <strong className="mono-text cost-total-highlight">
                    {solCost.fundingSol.toFixed(4)} SOL
                  </strong>
                </div>
              </div>
            ) : (
              <div className="cost-breakdown-grid">
                <div className="cost-row">
                  <span>850 B Chunks / 80 KiB Calldata Batches</span>
                  <strong className="mono-text">
                    {bscCost.chunkCount.toLocaleString("en-US")} chunks / {bscCost.batchCount.toLocaleString("en-US")} batches
                  </strong>
                </div>
                <div className="cost-row">
                  <span>Total EVM Transactions / Gas</span>
                  <strong className="mono-text">
                    {bscCost.totalTxCount.toLocaleString("en-US")} txs ({(Number(bscCost.totalGas) / 1e6).toFixed(2)}M gas)
                  </strong>
                </div>
                <div className="cost-row">
                  <span>IQ Contract Fees (linkedListFee + basicFee)</span>
                  <strong className="mono-text">{bscCost.protocolFeeBnb.toFixed(5)} BNB</strong>
                </div>
                <div className="cost-row">
                  <span>EIP-7623 Calldata + Execution Gas ({formatGwei(bscCost.gasPriceWei)})</span>
                  <strong className="mono-text">{bscCost.estimatedGasFeeBnb.toFixed(5)} BNB</strong>
                </div>
                <div className="cost-row cost-row-total">
                  <span>Recommended Funding (+35% buffer, ~{bscCost.estimatedSeconds}s)</span>
                  <strong className="mono-text cost-total-highlight">
                    {bscCost.recommendedFundingBnb.toFixed(5)} BNB
                  </strong>
                </div>
              </div>
            )}
          </div>

          <div className="wallet-connect-card">
            <div className="wallet-connect-head">
              <div className="wallet-connect-title">
                <WalletIcon size={15} />
                <strong>{chain === "solana" ? "Solana Wallet" : "BSC Wallet (Chain 56)"}</strong>
              </div>
              {activeWallet && (
                <button
                  type="button"
                  className="sidebar-reset-btn"
                  onClick={() => {
                    if (chain === "solana") {
                      setSolWallet(null);
                      setSolBalanceSol(null);
                    } else {
                      setEvmWallet(null);
                      setBnbBalance(null);
                    }
                  }}
                >
                  Disconnect
                </button>
              )}
            </div>

            {activeWallet ? (
              <div className="wallet-connected-row">
                <div className="wallet-connected-meta">
                  <span className="live-dot live-dot-live" aria-hidden="true" />
                  <strong>{activeWallet.name}</strong>
                  <code className="mono-text">{shortHash(activeWallet.address, 6, 4)}</code>
                  {chain === "bsc" && evmWallet && (
                    <span className="file-role-tag mono-text">chainId {evmWallet.chainId}</span>
                  )}
                </div>
                <div className="wallet-balance-meta mono-text">
                  {activeWalletBalance === null
                    ? "Reading balance..."
                    : chain === "solana"
                      ? `Balance: ${activeWalletBalance.toFixed(4)} SOL`
                      : `Balance: ${activeWalletBalance.toFixed(5)} BNB`}
                  {balanceShortfall && (
                    <span className="wallet-shortfall">
                      {" "}
                      (needs {requiredFunds.toFixed(4)} {chain === "solana" ? "SOL" : "BNB"})
                    </span>
                  )}
                </div>
              </div>
            ) : chain === "solana" ? (
              solOptions.length > 0 ? (
                <div className="wallet-options-row">
                  {solOptions.map((wallet) => (
                    <button
                      key={wallet.id}
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={connectingId !== null}
                      onClick={() => void handleConnectSolana(wallet.id)}
                    >
                      {wallet.icon && (
                        <img src={wallet.icon} alt="" width={14} height={14} className="wallet-icon-img" />
                      )}
                      <span>{connectingId === wallet.id ? "Connecting..." : `Connect ${wallet.name}`}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="wallet-empty-note">
                  No Solana browser wallet detected (Wallet Standard, Phantom, Solflare, or Backpack). Install an
                  extension to check live balance and sign on-chain inscriptions.
                </p>
              )
            ) : evmOptions.length > 0 ? (
              <div className="wallet-options-row">
                {evmOptions.map((wallet) => (
                  <button
                    key={wallet.id}
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={connectingId !== null}
                    onClick={() => void handleConnectEvm(wallet)}
                  >
                    {wallet.icon && (
                      <img src={wallet.icon} alt="" width={14} height={14} className="wallet-icon-img" />
                    )}
                    <span>{connectingId === wallet.id ? "Switching to BSC..." : `Connect ${wallet.name}`}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="wallet-empty-note">
                No EVM browser wallet detected (EIP-6963 / MetaMask / Rabby). Install an EVM wallet extension to
                connect on BNB Smart Chain (chainId 56).
              </p>
            )}

            {walletError && <div className="form-error">{walletError}</div>}
          </div>

          <div className="manifest-preview-box">
            <div className="code-block-topbar">
              <span className="mono-text">
                IQ v7 Manifest Draft ({cleanRepoId})
              </span>
              {manifestJson && (
                <div className="manifest-topbar-actions">
                  <button
                    type="button"
                    className="code-copy-btn"
                    onClick={() => void copy("manifest-json", manifestJson, "v7 manifest JSON")}
                  >
                    {copiedKey === "manifest-json" ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                    <span>{copiedKey === "manifest-json" ? "Copied JSON" : "Copy JSON"}</span>
                  </button>
                  <button type="button" className="code-copy-btn" onClick={downloadManifest}>
                    <DownloadIcon size={12} />
                    <span>Download</span>
                  </button>
                </div>
              )}
            </div>
            {manifestJson ? (
              <pre className="manifest-preview-pre">
                <code>{manifestJson}</code>
              </pre>
            ) : (
              <div className="manifest-empty-note">
                <ShieldCheckIcon size={14} />
                <span>
                  {hashingInProgress
                    ? "Computing Web Crypto SHA-256..."
                    : "Drop or choose a local file above to compute its real SHA-256 and build a ready-to-inscribe v7 manifest. No placeholder hashes are generated."}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="dialog-footer">
          <div className="dialog-footer-note">
            Connecting a wallet reads public balance only. Transactions are signed explicitly in your wallet when
            inscribing.
          </div>
          <div className="dialog-footer-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => dialogRef.current?.close()}
            >
              Close
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!manifestJson || Boolean(ownerError || nameError)}
              onClick={downloadManifest}
            >
              <DownloadIcon size={13} />
              <span>Export v7 Manifest</span>
            </button>
            <a
              href={buildInscribeHandoffUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary-amber"
            >
              <span>Inscribe on inscribe.codes</span>
              <ExternalLinkIcon size={12} />
            </a>
          </div>
        </div>
      </div>
    </dialog>
  );
}
