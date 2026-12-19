import { useEffect, useId, useRef, useState } from "react";
import { TASK_METADATA, TASK_ORDER } from "../data/verified-catalog.ts";
import {
  buildPreviewManifestJson,
  detectFileSpec,
  detectPrimaryRepoFormat,
  estimateBscIqCost,
  estimateSolanaIqCost,
} from "../lib/cost-estimator.ts";
import { BSC_IQ_CONTRACT, formatBytes, SOLANA_BOARD_PDA } from "../lib/links.ts";
import type { ChainId, TaskId } from "../types.ts";
import { CheckIcon, CloseIcon, CopyIcon, FileIcon, ShieldCheckIcon } from "./Icons.tsx";

interface NewModelModalProps {
  readonly open: boolean;
  readonly initialChain: ChainId;
  readonly initialRepoName?: string;
  readonly onClose: () => void;
}

interface DraftFile {
  readonly name: string;
  readonly bytes: number;
}

const SAMPLE_PRESETS: readonly { label: string; files: readonly DraftFile[]; task: TaskId }[] = [
  {
    label: "50 MiB ONNX (INT8)",
    task: "text-to-speech",
    files: [{ name: "my-voice-model-int8.onnx", bytes: 50 * 1024 * 1024 }],
  },
  {
    label: "220 MiB GGUF (Q4_K_M)",
    task: "text-generation",
    files: [{ name: "edge-llm-350m.Q4_K_M.gguf", bytes: 220 * 1024 * 1024 }],
  },
  {
    label: "Multi-file Safetensors (120 MiB)",
    task: "vision",
    files: [
      { name: "model-00001-of-00002.safetensors", bytes: 80 * 1024 * 1024 },
      { name: "vision-encoder.safetensors", bytes: 38 * 1024 * 1024 },
      { name: "tokenizer.json", bytes: 2 * 1024 * 1024 },
    ],
  },
];

export function NewModelModal({
  open,
  initialChain,
  initialRepoName,
  onClose,
}: NewModelModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [owner, setOwner] = useState("community");
  const [modelName, setModelName] = useState("my-onchain-model");
  const [task, setTask] = useState<TaskId>("text-generation");
  const [license, setLicense] = useState("Apache-2.0");
  const [chain, setChain] = useState<ChainId>(initialChain);
  const [includeBurnerSetup, setIncludeBurnerSetup] = useState(true);
  const [files, setFiles] = useState<readonly DraftFile[]>([
    { name: "example-model-350m.Q4_K_M.gguf", bytes: 220 * 1024 * 1024 },
  ]);
  const [dragging, setDragging] = useState(false);
  const [copiedManifest, setCopiedManifest] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  useEffect(() => {
    setChain(initialChain);
  }, [initialChain]);

  useEffect(() => {
    if (initialRepoName) {
      const parts = initialRepoName.split("/");
      if (parts.length === 2) {
        setOwner(parts[0]!);
        setModelName(parts[1]!);
      } else {
        setModelName(initialRepoName);
      }
    }
  }, [initialRepoName]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without native dialog closedby="any" (e.g. Safari/WebKit).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const next: DraftFile[] = Array.from(fileList).map((f) => ({
      name: f.name,
      bytes: Math.max(1, f.size),
    }));
    setFiles(next);
    setWalletNotice(null);
  };

  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const detectedSpecs = files.map((f) => detectFileSpec(f.name, f.bytes));
  const primaryDetected = detectPrimaryRepoFormat(files);
  const solCost = estimateSolanaIqCost(totalBytes, {
    includeBurnerSetup,
    fileCount: files.length,
  });
  const bscCost = estimateBscIqCost(totalBytes, {
    fileCount: files.length,
  });

  const cleanRepoId = `${owner.trim() || "community"}/${modelName.trim() || "model"}`;
  const manifestPreview = buildPreviewManifestJson({
    repoId: cleanRepoId,
    filename: files[0]?.name ?? "model.onnx",
    bytes: files[0]?.bytes ?? totalBytes,
    chain,
    task,
    quant: primaryDetected.quant,
    summary: `Permanent ${primaryDetected.format} (${primaryDetected.quant}) weights inscribed via IQ Hub.`,
  });

  const copyManifest = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(manifestPreview).catch(() => {});
    }
    setCopiedManifest(true);
    window.setTimeout(() => setCopiedManifest(false), 1800);
  };

  return (
    <dialog
      ref={dialogRef}
      className="new-model-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setWalletNotice(null);
        onClose();
      }}
    >
      <div className="dialog-shell">
        <div className="dialog-header">
          <div>
            <h1 id={titleId} className="dialog-title">
              Create a new on-chain model repository
            </h1>
            <p className="dialog-subtitle">
              Inscribe permanent model weights to Solana IQ or BSC IQ using Forever Magnet v7
              manifests.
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
          <div className="preview-safety-banner">
            <ShieldCheckIcon size={15} />
            <span>
              <strong>Local Preview Mode (0 SOL / 0 BNB spent):</strong> Cost math and manifest
              generation run 100% locally. Wallet broadcast is intentionally disabled here.
            </span>
          </div>

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Owner / Organization</span>
              <input
                type="text"
                className="form-input mono-text"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="your-org"
                autoFocus
              />
            </label>

            <label className="form-field">
              <span className="form-label">Model Name</span>
              <input
                type="text"
                className="form-input mono-text"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="model-name"
              />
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
            <span className="form-label">Target Chain & Storage Pipeline</span>
            <div className="chain-choice-grid" role="radiogroup" aria-label="Target blockchain">
              <button
                type="button"
                role="radio"
                aria-checked={chain === "solana"}
                className={`chain-choice-card${chain === "solana" ? " is-selected" : ""}`}
                onClick={() => {
                  setChain("solana");
                  setWalletNotice(null);
                }}
              >
                <div className="chain-choice-head">
                  <span className="chain-dot chain-dot-solana" aria-hidden="true" />
                  <strong>Solana IQ</strong>
                  <span className="chain-choice-tag">txv1 TPU Blast</span>
                </div>
                <p>
                  Batched SIMD-0296/0385 txv1 chunks via /tpu/blast. Indexed on board PDA{" "}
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
                  setWalletNotice(null);
                }}
              >
                <div className="chain-choice-head">
                  <span className="chain-dot chain-dot-bsc" aria-hidden="true" />
                  <strong>BSC IQ</strong>
                  <span className="chain-choice-tag">iq-ethereum-sdk</span>
                </div>
                <p>
                  80 KiB calldata batches to contract{" "}
                  <code className="inline-mono">{BSC_IQ_CONTRACT.slice(0, 10)}...</code> with EIP-7623
                  gas quoting.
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
              Drag and drop <code className="inline-mono">.gguf</code>,{" "}
              <code className="inline-mono">.onnx</code>, or{" "}
              <code className="inline-mono">.safetensors</code> files here
            </p>
            <div className="dropzone-actions">
              <label className="btn-secondary btn-sm file-picker-label">
                <span>Select local files</span>
                <input
                  type="file"
                  multiple
                  accept=".gguf,.onnx,.onnx_data,.safetensors,.json,.txt,.bin"
                  className="sr-only"
                  onChange={(e) => handleFilesSelected(e.target.files)}
                />
              </label>

              <span className="dropzone-or">or simulate:</span>
              {SAMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="preset-chip"
                  onClick={() => {
                    setFiles(preset.files);
                    setTask(preset.task);
                    setWalletNotice(null);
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
                Detected Files ({detectedSpecs.length}) - Total{" "}
                <strong className="mono-text">{formatBytes(totalBytes)}</strong>
              </span>
              <span className="detected-summary-pill mono-text">
                {primaryDetected.format} / {primaryDetected.quant}
              </span>
            </div>
            <ul className="detected-files-list">
              {detectedSpecs.map((spec, idx) => (
                <li key={`${spec.name}-${idx}`} className="detected-file-row">
                  <span className="detected-file-left">
                    <FileIcon size={13} />
                    <span className="mono-text">{spec.name}</span>
                  </span>
                  <span className="detected-file-right mono-text">
                    <span className="file-role-tag">{spec.format}</span>
                    {spec.quant !== "N/A" && <span className="file-role-tag">{spec.quant}</span>}
                    <span>{formatBytes(spec.bytes)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="cost-calculator-card">
            <div className="cost-card-head">
              <h2>
                Live On-Chain Cost Estimator ({chain === "solana" ? "Solana IQ" : "BSC IQ"})
              </h2>
              {chain === "solana" && (
                <label className="cost-checkbox-label">
                  <input
                    type="checkbox"
                    checked={includeBurnerSetup}
                    onChange={(e) => setIncludeBurnerSetup(e.target.checked)}
                  />
                  <span>Include one-time burner rent</span>
                </label>
              )}
            </div>

            {chain === "solana" ? (
              <div className="cost-breakdown-grid">
                <div className="cost-row">
                  <span>Base64 Payload / Chunks (txv1)</span>
                  <strong className="mono-text">
                    {formatBytes(solCost.encodedBase64Bytes)} /{" "}
                    {solCost.chunkCount.toLocaleString("en-US")} chunks
                  </strong>
                </div>
                <div className="cost-row">
                  <span>TPU Blast Batches (50 txs/batch)</span>
                  <strong className="mono-text">
                    {solCost.tpuBlastBatches.toLocaleString("en-US")} batches (
                    {solCost.totalTxCount.toLocaleString("en-US")} txs)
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
                {includeBurnerSetup && (
                  <div className="cost-row">
                    <span>One-Time IQ Burner Setup Rent</span>
                    <strong className="mono-text">{solCost.burnerSetupRentSol.toFixed(5)} SOL</strong>
                  </div>
                )}
                <div className="cost-row cost-row-total">
                  <span>Estimated Total Permanent Inscription</span>
                  <strong className="mono-text cost-total-highlight">
                    {solCost.estimatedTotalSol.toFixed(4)} SOL (~{solCost.estimatedSeconds}s)
                  </strong>
                </div>
              </div>
            ) : (
              <div className="cost-breakdown-grid">
                <div className="cost-row">
                  <span>850 B Chunks / 80 KiB Calldata Batches</span>
                  <strong className="mono-text">
                    {bscCost.chunkCount.toLocaleString("en-US")} chunks /{" "}
                    {bscCost.batchCount.toLocaleString("en-US")} batches
                  </strong>
                </div>
                <div className="cost-row">
                  <span>Total EVM Transactions</span>
                  <strong className="mono-text">{bscCost.totalTxCount.toLocaleString("en-US")} txs</strong>
                </div>
                <div className="cost-row">
                  <span>IQ Contract Protocol Fee</span>
                  <strong className="mono-text">{bscCost.protocolFeeBnb.toFixed(5)} BNB</strong>
                </div>
                <div className="cost-row">
                  <span>EIP-7623 Calldata + Execution Gas (0.1 Gwei)</span>
                  <strong className="mono-text">{bscCost.estimatedGasFeeBnb.toFixed(5)} BNB</strong>
                </div>
                <div className="cost-row cost-row-total">
                  <span>Recommended Burner Funding (+35% buffer)</span>
                  <strong className="mono-text cost-total-highlight">
                    {bscCost.recommendedFundingBnb.toFixed(5)} BNB (~{bscCost.estimatedSeconds}s)
                  </strong>
                </div>
              </div>
            )}
          </div>

          <div className="manifest-preview-box">
            <div className="code-block-topbar">
              <span className="mono-text">Forever Magnet v7 Manifest Preview ({cleanRepoId})</span>
              <button type="button" className="code-copy-btn" onClick={copyManifest}>
                {copiedManifest ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                <span>{copiedManifest ? "Copied JSON" : "Copy JSON"}</span>
              </button>
            </div>
            <pre className="manifest-preview-pre">
              <code>{manifestPreview}</code>
            </pre>
          </div>

          {walletNotice && <div className="wallet-notice-box">{walletNotice}</div>}
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary-amber"
            onClick={() =>
              setWalletNotice(
                chain === "solana"
                  ? `Local preview active: connect Phantom/Backpack on live IQ Hub to inscribe ${cleanRepoId} (${solCost.estimatedTotalSol.toFixed(4)} SOL). 0 SOL spent.`
                  : `Local preview active: connect MetaMask (BSC Chain 56) on live IQ Hub to inscribe ${cleanRepoId} (${bscCost.recommendedFundingBnb.toFixed(5)} BNB). 0 BNB spent.`,
              )
            }
          >
            {chain === "solana"
              ? "Connect Solana Wallet (Preview)"
              : "Connect BSC Wallet (Preview)"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
