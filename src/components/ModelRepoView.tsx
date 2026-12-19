import { useEffect, useRef, useState } from "react";
import { TASK_METADATA } from "../data/verified-catalog.ts";
import {
  BSC_DB_ROOT,
  BSC_IQ_CONTRACT,
  BSC_TABLE_NAME,
  buildBscAddressUrl,
  buildExplorerTxUrl,
  buildForeverMagnetUrl,
  buildGatewayMediaUrl,
  buildGatewayTableUrl,
  buildGatewayViewUrl,
  buildSolscanAccountUrl,
  buildTorrentWebSeedUrl,
  buildWebSeedMagnetUri,
  buildWeightsRunUrl,
  DEFAULT_GATEWAY,
  FALLBACK_GATEWAY,
  formatBytes,
  formatExactBytes,
  formatRelativeTime,
  shortHash,
  SOLANA_BOARD_PDA,
} from "../lib/links.ts";
import { estimateSolanaIqCost } from "../lib/cost-estimator.ts";
import type { ModelFileEntry, ModelRepo, RepoTab } from "../types.ts";
import {
  BoltIcon,
  BranchIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  HeartIcon,
  OrgAvatar,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  TaskIcon,
} from "./Icons.tsx";

interface ModelRepoViewProps {
  readonly repo: ModelRepo;
  readonly isLiked: boolean;
  readonly onToggleLike: (repoId: string) => void;
  readonly onBack: () => void;
  readonly onOpenUploadForRepo: (repo: ModelRepo) => void;
}

const REPO_TABS: readonly { id: RepoTab; label: string }[] = [
  { id: "card", label: "Model card" },
  { id: "files", label: "Files and versions" },
  { id: "proof", label: "On-chain Proof" },
];

export function ModelRepoView({
  repo,
  isLiked,
  onToggleLike,
  onBack,
  onOpenUploadForRepo,
}: ModelRepoViewProps) {
  const [activeTab, setActiveTab] = useState<RepoTab>("card");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fileFilter, setFileFilter] = useState("");
  const [snippetTab, setSnippetTab] = useState<"js" | "curl" | "torrent">("js");
  const [useModelOpen, setUseModelOpen] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveTab("card");
    setFileFilter("");
    setUseModelOpen(false);
  }, [repo.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyText = (key: string, text: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const taskMeta = TASK_METADATA[repo.task];
  const primaryFile: ModelFileEntry = repo.files[0]!;
  const primaryMediaUrl = buildGatewayMediaUrl(primaryFile.sourceSig, repo.chain);
  const primaryTorrentFile =
    repo.files.find((f) => Boolean(f.manifestSig && f.infoHash)) ??
    repo.files.find((f) => Boolean(f.manifestSig)) ??
    repo.files.find((f) => Boolean(f.infoHash)) ??
    null;
  const primaryMagnetUri = primaryTorrentFile ? buildWebSeedMagnetUri(primaryTorrentFile) : null;
  const primaryTorrentUrl = primaryTorrentFile?.manifestSig
    ? buildTorrentWebSeedUrl(primaryTorrentFile.manifestSig)
    : primaryMagnetUri;
  const weightsUrl = buildWeightsRunUrl(repo);
  const solStorageEstimate = estimateSolanaIqCost(repo.totalBytes, {
    fileCount: repo.files.length,
    includeBurnerSetup: false,
  });

  const filteredFiles = repo.files.filter((file) => {
    const q = fileFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      file.filename.toLowerCase().includes(q) ||
      file.role.toLowerCase().includes(q) ||
      file.sha256.toLowerCase().includes(q)
    );
  });

  const jsSnippet = `// Stream permanently inscribed weights directly from Solana IQ Gateway
const WEIGHTS_URL = "${primaryMediaUrl}";
const EXPECTED_SHA256 = "${primaryFile.sha256}";

const res = await fetch(WEIGHTS_URL);
if (!res.ok) throw new Error(\`Gateway HTTP \${res.status}\`);
const bytes = new Uint8Array(await res.arrayBuffer());

// Verify cryptographic SHA-256 digest before running inference
const digestBuf = await crypto.subtle.digest("SHA-256", bytes);
const digestHex = [...new Uint8Array(digestBuf)]
  .map((b) => b.toString(16).padStart(2, "0"))
  .join("");
if (digestHex !== EXPECTED_SHA256) throw new Error("SHA-256 mismatch");
console.log("Verified", "${primaryFile.filename}", bytes.byteLength, "bytes");`;

  const curlSnippet = `# Direct HTTP byte-range download from IQ Gateway (no API key required)
curl -L -o "${primaryFile.filename}" \\
  "${primaryMediaUrl}"

# Verify SHA-256 integrity
echo "${primaryFile.sha256}  ${primaryFile.filename}" | shasum -a 256 -c`;

  const torrentSnippet = primaryTorrentFile?.manifestSig && primaryMagnetUri
    ? `# Download BitTorrent v1 .torrent with permanent IQ HTTP WebSeed
curl -L -o "${primaryTorrentFile.filename}.torrent" \\
  "${buildTorrentWebSeedUrl(primaryTorrentFile.manifestSig)}"

# Or open WebSeed magnet directly in aria2c / Transmission / qBittorrent
aria2c "${primaryMagnetUri}"`
    : primaryMagnetUri
      ? `# Open WebSeed magnet link pointing directly to IQ Gateway
aria2c "${primaryMagnetUri}"`
      : `# Direct multi-connection HTTP Range download from IQ Gateway
aria2c -x 8 -s 8 -o "${primaryFile.filename}" "${primaryMediaUrl}"`;

  const activeSnippet =
    snippetTab === "js" ? jsSnippet : snippetTab === "curl" ? curlSnippet : torrentSnippet;

  const handleTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % REPO_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + REPO_TABS.length) % REPO_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = REPO_TABS.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = REPO_TABS[nextIndex]!;
      setActiveTab(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="repo-page">
      <section className="repo-header">
        <div className="repo-header-inner">
          <div className="repo-breadcrumb-row">
            <button type="button" className="repo-back-link" onClick={onBack}>
              ← Back to Models
            </button>
          </div>

          <div className="repo-title-row">
            <div className="repo-identity">
              <OrgAvatar org={repo.org} size={22} />
              <h1 className="repo-h1">
                <span className="repo-org">{repo.org}</span>
                <span className="repo-slash">/</span>
                <span className="repo-name">{repo.name}</span>
              </h1>
              <button
                type="button"
                className="icon-copy-btn"
                onClick={() => copyText("repo-id", repo.repoId)}
                aria-label="Copy repository ID"
                title="Copy repository ID"
              >
                {copiedKey === "repo-id" ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              </button>
            </div>

            <div className="repo-header-pills">
              <button
                type="button"
                className={`repo-like-btn${isLiked ? " is-liked" : ""}`}
                aria-pressed={isLiked}
                onClick={() => onToggleLike(repo.repoId)}
              >
                <HeartIcon size={13} filled={isLiked} />
                <span>Like</span>
                <span className="repo-like-count">{repo.likes + (isLiked ? 1 : 0)}</span>
              </button>

              <span className={`repo-chain-pill chain-${repo.chain}`}>
                <span className={`chain-dot chain-dot-${repo.chain}`} aria-hidden="true" />
                <span>{repo.chain === "solana" ? "Solana IQ" : "BSC IQ"}</span>
              </span>
            </div>
          </div>

          <div className="repo-tag-row">
            <span className="repo-tag-pill">
              <span
                className="pill-icon-well"
                style={{ backgroundColor: taskMeta.tintBg, color: taskMeta.color }}
              >
                <TaskIcon task={repo.task} />
              </span>
              <span>{repo.taskLabel}</span>
            </span>
            <span className="repo-tag-pill mono-text">{repo.format}</span>
            <span className="repo-tag-pill mono-text">{repo.quant}</span>
            <span className="repo-tag-pill mono-text">{repo.paramLabel} params</span>
            <span className="repo-tag-pill mono-text">{formatBytes(repo.totalBytes)}</span>
            <span className="repo-tag-pill">License: {repo.license}</span>
            {repo.verified && (
              <span className="repo-tag-pill tag-verified">
                <ShieldCheckIcon size={13} />
                <span>SHA-256 Verified</span>
              </span>
            )}
            {repo.tags.slice(0, 4).map((tag) => (
              <span key={tag} className="repo-tag-pill tag-muted">
                {tag}
              </span>
            ))}
          </div>

          <div className="repo-tabs-bar">
            <div className="repo-tablist" role="tablist" aria-label="Model repository sections">
              {REPO_TABS.map((tab, idx) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`repo-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    tabIndex={selected ? 0 : -1}
                    aria-selected={selected}
                    className={`repo-tab-btn${selected ? " is-selected" : ""}`}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    <span>{tab.label}</span>
                    {tab.id === "files" && (
                      <>
                        <span className="iq-xet-badge">IQ</span>
                        <span className="tab-count">{repo.files.length}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="repo-actions-group">
              {repo.browserRunnable && (
                <a
                  href={weightsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="repo-run-cta"
                >
                  <BoltIcon size={14} />
                  <span>Run in Browser</span>
                  <ExternalLinkIcon size={12} />
                </a>
              )}

              {primaryTorrentUrl && (
                <button
                  type="button"
                  className="repo-action-btn"
                  onClick={() => copyText("torrent-link", primaryTorrentUrl)}
                >
                  {copiedKey === "torrent-link" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                  <span>{copiedKey === "torrent-link" ? "Copied .torrent" : "Copy .torrent"}</span>
                </button>
              )}

              <div className="use-model-wrap">
                <button
                  type="button"
                  className="repo-action-btn"
                  aria-expanded={useModelOpen}
                  onClick={() => setUseModelOpen((prev) => !prev)}
                >
                  <span>Use this model</span>
                  <span aria-hidden="true">▾</span>
                </button>
                {useModelOpen && (
                  <div className="use-model-popover">
                    <div className="use-model-header">
                      <strong>Stream {repo.name}</strong>
                      <button
                        type="button"
                        className="popover-close-btn"
                        onClick={() => setUseModelOpen(false)}
                      >
                        Close
                      </button>
                    </div>
                    <p className="use-model-sub">
                      Copy a direct gateway download command or open in weights.sol:
                    </p>
                    <pre className="mini-code-block">{`curl -L -o "${primaryFile.filename}" "${primaryMediaUrl}"`}</pre>
                    <div className="use-model-actions">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() =>
                          copyText(
                            "popover-curl",
                            `curl -L -o "${primaryFile.filename}" "${primaryMediaUrl}"`,
                          )
                        }
                      >
                        {copiedKey === "popover-curl" ? "Copied curl" : "Copy curl"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setUseModelOpen(false);
                          setActiveTab("files");
                        }}
                      >
                        Browse all {repo.files.length} files
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="repo-body">
        {activeTab === "card" && (
          <div
            role="tabpanel"
            aria-labelledby="repo-tab-card"
            className="repo-card-grid"
          >
            <article className="repo-readme">
              <div className="repo-notice-banner">
                <ShieldCheckIcon size={15} />
                <span>
                  Permanently inscribed on{" "}
                  <strong>{repo.chain === "solana" ? "Solana Mainnet" : "BNB Smart Chain"}</strong>{" "}
                  via IQ Code-In. Indexed on board PDA{" "}
                  <code className="inline-mono">{shortHash(SOLANA_BOARD_PDA, 8, 6)}</code> and
                  streamed over HTTP Range from{" "}
                  <code className="inline-mono">gateway.solanainternet.com</code>.
                </span>
              </div>

              <div className="readme-hero-card">
                <div className="readme-hero-top">
                  <OrgAvatar org={repo.org} size={36} />
                  <div>
                    <h2 className="readme-hero-title">{repo.name}</h2>
                    <p className="readme-hero-arch">{repo.architecture}</p>
                  </div>
                </div>
                <div className="readme-hero-stats">
                  <div className="readme-stat">
                    <span className="readme-stat-label">Parameters</span>
                    <span className="readme-stat-val mono-text">{repo.paramLabel}</span>
                  </div>
                  <div className="readme-stat">
                    <span className="readme-stat-label">Format / Quant</span>
                    <span className="readme-stat-val mono-text">
                      {repo.format} ({repo.quant})
                    </span>
                  </div>
                  <div className="readme-stat">
                    <span className="readme-stat-label">On-Chain Size</span>
                    <span className="readme-stat-val mono-text">{formatBytes(repo.totalBytes)}</span>
                  </div>
                  <div className="readme-stat">
                    <span className="readme-stat-label">Grouped Files</span>
                    <span className="readme-stat-val mono-text">{repo.files.length}</span>
                  </div>
                </div>
              </div>

              <section className="readme-section">
                <h2>Model Summary</h2>
                <p>{repo.summary}</p>
                <ul className="readme-bullet-list">
                  {repo.modelCardNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </section>

              <section className="readme-section">
                <h2>Architecture & Storage Specification</h2>
                <div className="spec-kv-grid">
                  <div className="spec-kv">
                    <span className="spec-k">Task</span>
                    <span className="spec-v">{repo.taskLabel}</span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Architecture</span>
                    <span className="spec-v">{repo.architecture}</span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Browser Runtime</span>
                    <span className="spec-v">{repo.runtimeEngine}</span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Device Compatibility</span>
                    <span className="spec-v">
                      {repo.deviceTier === "phone-desktop"
                        ? "Phone + Desktop (Mobile safe)"
                        : "Desktop browser recommended"}
                    </span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Storage Layer</span>
                    <span className="spec-v">
                      IQ Code-In txv1 ({solStorageEstimate.chunkCount.toLocaleString("en-US")} chunks)
                    </span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">License</span>
                    <span className="spec-v">{repo.license}</span>
                  </div>
                </div>
              </section>

              <section className="readme-section">
                <div className="snippet-header">
                  <h2>Quick Start Usage</h2>
                  <div className="snippet-tabs" role="tablist" aria-label="Code snippet format">
                    {(
                      [
                        { id: "js", label: "JavaScript" },
                        { id: "curl", label: "curl" },
                        { id: "torrent", label: ".torrent WebSeed" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={snippetTab === item.id}
                        className={`snippet-tab-btn${snippetTab === item.id ? " is-active" : ""}`}
                        onClick={() => setSnippetTab(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="code-block-shell">
                  <div className="code-block-topbar">
                    <span className="mono-text">
                      {snippetTab === "js"
                        ? "fetch-verified.js"
                        : snippetTab === "curl"
                          ? "download.sh"
                          : "webseed.sh"}
                    </span>
                    <button
                      type="button"
                      className="code-copy-btn"
                      onClick={() => copyText(`snippet-${snippetTab}`, activeSnippet)}
                    >
                      {copiedKey === `snippet-${snippetTab}` ? (
                        <>
                          <CheckIcon size={12} />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <CopyIcon size={12} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="code-block-pre">
                    <code>{activeSnippet}</code>
                  </pre>
                </div>
              </section>
            </article>

            <aside className="repo-sidebar" aria-label="Model metadata and runtime">
              <div className="repo-side-card">
                <div className="side-card-head">
                  <div>
                    <div className="side-muted-label">On-chain availability</div>
                    <div className="side-big-stat">100% Permanent</div>
                  </div>
                  <svg
                    width="96"
                    height="32"
                    viewBox="0 0 96 32"
                    fill="none"
                    aria-hidden="true"
                    className="sparkline-svg"
                  >
                    <path
                      d="M2 24 L14 20 L24 22 L38 14 L50 16 L62 10 L74 12 L84 6 L94 8"
                      stroke="#818cf8"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <p className="side-card-caption">
                  Immutable ledger storage with zero monthly hosting fees. Verified by SHA-256 on
                  every client stream.
                </p>
              </div>

              <div className="repo-side-card">
                <h3 className="side-card-title">
                  <span className="side-title-icon">◇</span>
                  <span>{repo.format} Weights</span>
                </h3>
                <div className="side-pill-grid">
                  <div className="side-metric-pill">
                    <span className="side-metric-k">Model size</span>
                    <span className="side-metric-v mono-text">{repo.paramLabel} params</span>
                  </div>
                  <div className="side-metric-pill">
                    <span className="side-metric-k">Tensor type</span>
                    <span className="side-metric-v mono-text">{repo.quant}</span>
                  </div>
                  <div className="side-metric-pill">
                    <span className="side-metric-k">Total bytes</span>
                    <span className="side-metric-v mono-text">{formatBytes(repo.totalBytes)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="side-inline-link-btn"
                  onClick={() => setActiveTab("files")}
                >
                  ↗ Files info ({repo.files.length} {repo.files.length === 1 ? "file" : "files"})
                </button>
              </div>

              <div className="repo-side-card">
                <div className="side-title-row">
                  <h3 className="side-card-title">
                    <BoltIcon size={14} />
                    <span>In-Browser Runtime</span>
                  </h3>
                  <span className="side-live-badge">LIVE</span>
                </div>
                <div className="side-runtime-task">
                  <TaskIcon task={repo.task} />
                  <span>{repo.taskLabel}</span>
                </div>
                <p className="side-card-caption">{repo.runtimeEngine}</p>
                {repo.browserRunnable ? (
                  <a
                    href={weightsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="side-weights-cta"
                  >
                    <BoltIcon size={14} />
                    <span>Launch on weights.sol</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                ) : (
                  <div className="side-muted-box">
                    Stream via IQ Gateway or WebSeed .torrent for local execution.
                  </div>
                )}
              </div>

              <div className="repo-side-card">
                <h3 className="side-card-title">
                  <span>Model tree for {repo.name}</span>
                </h3>
                <ul className="model-tree-list">
                  {repo.files.map((file) => (
                    <li key={file.id} className="model-tree-item">
                      <button
                        type="button"
                        className="model-tree-btn"
                        onClick={() => {
                          setFileFilter(file.filename);
                          setActiveTab("files");
                        }}
                      >
                        <span className="tree-branch-name">{file.role}</span>
                        <span className="tree-branch-size mono-text">
                          {formatBytes(file.bytes)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </div>
        )}

        {activeTab === "files" && (
          <div
            role="tabpanel"
            aria-labelledby="repo-tab-files"
            className="repo-files-panel"
          >
            <div className="files-toolbar">
              <div className="files-toolbar-left">
                <span className="branch-pill">
                  <BranchIcon size={13} />
                  <span>main</span>
                  <span aria-hidden="true">▾</span>
                </span>
                <span className="files-repo-crumb mono-text">{repo.name}</span>
                <span className="files-size-pill mono-text">{formatBytes(repo.totalBytes)}</span>
              </div>

              <div className="files-toolbar-right">
                <label className="go-to-file-wrap" aria-label="Filter files in this repository">
                  <SearchIcon size={13} />
                  <input
                    type="search"
                    className="go-to-file-input"
                    value={fileFilter}
                    onChange={(e) => setFileFilter(e.target.value)}
                    placeholder="Go to file"
                    spellCheck={false}
                  />
                </label>

                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => onOpenUploadForRepo(repo)}
                >
                  <PlusIcon size={13} />
                  <span>Upload file</span>
                </button>
              </div>
            </div>

            <div className="files-tree-card">
              <div className="files-commit-header">
                <div className="commit-left">
                  <OrgAvatar org={repo.org} size={18} />
                  <span className="commit-author mono-text">
                    {repo.signer ? shortHash(repo.signer, 6, 4) : repo.org}
                  </span>
                  <span className="commit-message">
                    Inscribed verified IQ Code-In v7 weights ({repo.files.length}{" "}
                    {repo.files.length === 1 ? "file" : "files"})
                  </span>
                  <a
                    href={buildExplorerTxUrl(primaryFile.sourceSig, repo.chain)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="commit-hash-badge mono-text"
                    title={primaryFile.sourceSig}
                  >
                    {primaryFile.sourceSig.slice(0, 7)}
                  </a>
                </div>
                <span className="commit-time">{formatRelativeTime(repo.updatedAt)}</span>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="files-table-caption"
                className="table-wrapper"
              >
                <table className="hf-files-table">
                  <caption id="files-table-caption" className="sr-only">
                    On-chain files and versions for {repo.repoId}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">File</th>
                      <th scope="col">Size</th>
                      <th scope="col">Storage</th>
                      <th scope="col">SHA-256 & Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFiles.map((file) => {
                      const mediaUrl = buildGatewayMediaUrl(file.sourceSig, file.chain);
                      const explorerUrl = buildExplorerTxUrl(file.sourceSig, file.chain);
                      const torrentUrl = file.manifestSig
                        ? buildTorrentWebSeedUrl(file.manifestSig)
                        : null;
                      const magnetUri = buildWebSeedMagnetUri(file);

                      return (
                        <tr key={file.id}>
                          <th scope="row" className="file-name-cell">
                            <div className="file-name-wrap">
                              <FileIcon size={14} />
                              <a
                                href={mediaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="file-name-link mono-text"
                              >
                                {file.filename}
                              </a>
                              <span className="file-role-tag">{file.role}</span>
                            </div>
                          </th>
                          <td className="file-size-cell" data-label="Size">
                            <div className="file-size-stack">
                              <span className="mono-text">{formatBytes(file.bytes)}</span>
                              <span className="file-exact-bytes mono-text">
                                {formatExactBytes(file.bytes)}
                              </span>
                            </div>
                          </td>
                          <td className="file-storage-cell" data-label="Storage">
                            <span className="iq-xet-badge" title="Stored permanently on IQ Code-In">
                              IQ
                            </span>
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tx-mini-link mono-text"
                              title={`Inspect transaction ${file.sourceSig}`}
                            >
                              {shortHash(file.sourceSig, 6, 4)}
                            </a>
                          </td>
                          <td className="file-actions-cell" data-label="Verification & Links">
                            <div className="file-actions-row">
                              <button
                                type="button"
                                className="sha-copy-pill mono-text"
                                title={`Copy SHA-256: ${file.sha256}`}
                                onClick={() => copyText(`sha-${file.id}`, file.sha256)}
                              >
                                {copiedKey === `sha-${file.id}` ? (
                                  <>
                                    <CheckIcon size={11} />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <span>sha256:{file.sha256.slice(0, 8)}</span>
                                    <CopyIcon size={11} />
                                  </>
                                )}
                              </button>

                              <a
                                href={mediaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="file-icon-action"
                                title="Direct IQ Gateway Download"
                              >
                                <DownloadIcon size={13} />
                                <span>Gateway</span>
                              </a>

                              {torrentUrl ? (
                                <a
                                  href={torrentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="file-icon-action"
                                  title="Download .torrent WebSeed file"
                                >
                                  <span>.torrent</span>
                                </a>
                              ) : magnetUri ? (
                                <button
                                  type="button"
                                  className="file-icon-action"
                                  onClick={() => copyText(`mag-${file.id}`, magnetUri)}
                                  title="Copy WebSeed magnet link"
                                >
                                  <span>
                                    {copiedKey === `mag-${file.id}` ? "Copied magnet" : "Magnet"}
                                  </span>
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === "proof" && (
          <div
            role="tabpanel"
            aria-labelledby="repo-tab-proof"
            className="repo-proof-panel"
          >
            <div className="proof-grid">
              <section className="proof-card">
                <h2 className="proof-card-title">On-Chain Registry & Gateway Pointers</h2>
                <dl className="proof-dl">
                  <div className="proof-dl-row">
                    <dt>Network</dt>
                    <dd>
                      {repo.chain === "solana"
                        ? "Solana Mainnet-Beta (IQ Code-In txv1)"
                        : "BNB Smart Chain Mainnet (Chain ID 56)"}
                    </dd>
                  </div>
                  <div className="proof-dl-row">
                    <dt>Solana Board PDA</dt>
                    <dd className="mono-text break-all">
                      <a
                        href={buildSolscanAccountUrl(SOLANA_BOARD_PDA)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link"
                      >
                        {SOLANA_BOARD_PDA}
                      </a>
                    </dd>
                  </div>
                  <div className="proof-dl-row">
                    <dt>Primary IQ Gateway</dt>
                    <dd className="mono-text break-all">
                      <a
                        href={buildGatewayTableUrl(repo.chain, DEFAULT_GATEWAY)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link"
                      >
                        {DEFAULT_GATEWAY}
                      </a>
                    </dd>
                  </div>
                  <div className="proof-dl-row">
                    <dt>Fallback Gateway</dt>
                    <dd className="mono-text break-all">{FALLBACK_GATEWAY}</dd>
                  </div>
                  <div className="proof-dl-row">
                    <dt>Forever Magnet Page</dt>
                    <dd className="mono-text break-all">
                      <a
                        href={buildForeverMagnetUrl(repo.primaryManifestSig ?? repo.primarySourceSig)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link"
                      >
                        {buildForeverMagnetUrl(repo.primaryManifestSig ?? repo.primarySourceSig)}
                      </a>
                    </dd>
                  </div>
                  <div className="proof-dl-row">
                    <dt>BSC Multichain Contract</dt>
                    <dd className="mono-text break-all">
                      <a
                        href={buildBscAddressUrl(BSC_IQ_CONTRACT)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link"
                      >
                        {BSC_IQ_CONTRACT}
                      </a>{" "}
                      ({BSC_DB_ROOT} / {BSC_TABLE_NAME})
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="proof-card">
                <h2 className="proof-card-title">Permanent Storage Breakdown</h2>
                <div className="proof-stats-grid">
                  <div className="proof-stat-box">
                    <span className="proof-stat-label">Total Verified Bytes</span>
                    <span className="proof-stat-value mono-text">
                      {formatExactBytes(repo.totalBytes)}
                    </span>
                  </div>
                  <div className="proof-stat-box">
                    <span className="proof-stat-label">On-Chain Chunks (txv1)</span>
                    <span className="proof-stat-value mono-text">
                      {solStorageEstimate.chunkCount.toLocaleString("en-US")}
                    </span>
                  </div>
                  <div className="proof-stat-box">
                    <span className="proof-stat-label">Grouped Artifacts</span>
                    <span className="proof-stat-value mono-text">{repo.files.length} files</span>
                  </div>
                  <div className="proof-stat-box">
                    <span className="proof-stat-label">Recurring Cloud Cost</span>
                    <span className="proof-stat-value mono-text">$0 / month</span>
                  </div>
                </div>
                <p className="proof-footnote">
                  Every file payload is reconstructed deterministically from validator history and
                  checked against its SHA-256 digest before inference or torrent WebSeed export.
                </p>
              </section>
            </div>

            <section className="proof-card">
              <h2 className="proof-card-title">
                Per-File Cryptographic Proofs ({repo.files.length})
              </h2>
              <div className="proof-files-list">
                {repo.files.map((file) => (
                  <div key={file.id} className="proof-file-item">
                    <div className="proof-file-head">
                      <strong className="mono-text">{file.filename}</strong>
                      <span className="mono-text">{formatExactBytes(file.bytes)}</span>
                    </div>
                    <div className="proof-file-kv">
                      <span className="proof-label">Source Tx:</span>
                      <a
                        href={buildExplorerTxUrl(file.sourceSig, file.chain)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link mono-text break-all"
                      >
                        {file.sourceSig}
                      </a>
                    </div>
                    {file.manifestSig && (
                      <div className="proof-file-kv">
                        <span className="proof-label">v7 Manifest Tx:</span>
                        <a
                          href={buildExplorerTxUrl(file.manifestSig, file.chain)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="proof-link mono-text break-all"
                        >
                          {file.manifestSig}
                        </a>
                      </div>
                    )}
                    <div className="proof-file-kv">
                      <span className="proof-label">SHA-256:</span>
                      <code className="mono-text break-all">{file.sha256}</code>
                    </div>
                    {file.infoHash && (
                      <div className="proof-file-kv">
                        <span className="proof-label">BT v1 InfoHash:</span>
                        <code className="mono-text break-all">{file.infoHash}</code>
                      </div>
                    )}
                    <div className="proof-file-links">
                      <a
                        href={buildGatewayMediaUrl(file.sourceSig, file.chain)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary btn-sm"
                      >
                        Gateway /media/
                      </a>
                      <a
                        href={buildGatewayViewUrl(file.manifestSig ?? file.sourceSig, file.chain)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary btn-sm"
                      >
                        Gateway /view/
                      </a>
                      <a
                        href={buildExplorerTxUrl(file.sourceSig, file.chain)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary btn-sm"
                      >
                        {file.chain === "solana" ? "Solscan Tx" : "BscScan Tx"}
                      </a>
                      {file.manifestSig && (
                        <a
                          href={buildTorrentWebSeedUrl(file.manifestSig)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary btn-sm"
                        >
                          Download .torrent
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
