import { useEffect, useMemo, useRef, useState } from "react";
import { datasetCategories, filterDatasets } from "../lib/datasets.ts";
import { downloadOnChainFile } from "../lib/download.ts";
import { resolveTorrentUrl } from "../lib/gateway.ts";
import {
  buildExplorerTxUrl,
  buildGatewayViewUrl,
  DEFAULT_GATEWAY,
  fileTorrentUrl,
  formatBytes,
  formatExactBytes,
  formatRelativeTime,
  formatUtcDate,
  shortHash,
} from "../lib/links.ts";
import { buildShareUrl } from "../lib/routing.ts";
import type { ChainFilter, ChainId, ModelFileEntry, OnChainDataset } from "../types.ts";
import { FileInspector } from "./FileInspector.tsx";
import {
  CheckIcon,
  CopyIcon,
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  LinkIcon,
  OrgAvatar,
  PlusIcon,
  ShieldCheckIcon,
} from "./Icons.tsx";
import { useCopyState, useToast } from "./Toast.tsx";

interface DatasetsViewProps {
  readonly datasets: readonly OnChainDataset[];
  readonly selectedDataset: OnChainDataset | null;
  readonly selectedFileName: string | null;
  readonly activeGateway?: string;
  readonly query: string;
  readonly chainFilter: ChainFilter;
  readonly onSelectDataset: (dataset: OnChainDataset) => void;
  readonly onSelectFile: (filename: string | null) => void;
  readonly onBack: () => void;
  readonly onResetFilters: () => void;
  readonly onOpenUpload: (chain: ChainId, repoName?: string) => void;
}

export function DatasetsView({
  datasets,
  selectedDataset,
  selectedFileName,
  activeGateway = DEFAULT_GATEWAY,
  query,
  chainFilter,
  onSelectDataset,
  onSelectFile,
  onBack,
  onResetFilters,
  onOpenUpload,
}: DatasetsViewProps) {
  const [category, setCategory] = useState<string | null>(null);
  const [downloadingIds, setDownloadingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failedDownloadIds, setFailedDownloadIds] = useState<ReadonlySet<string>>(() => new Set());
  const downloadControllersRef = useRef(new Map<string, AbortController>());
  const torrentCopyAbortRef = useRef<AbortController | null>(null);
  const { notify } = useToast();
  const { copiedKey, copy } = useCopyState();

  useEffect(() => {
    setDownloadingIds(new Set());
    setFailedDownloadIds(new Set());
    return () => {
      for (const controller of downloadControllersRef.current.values()) {
        controller.abort();
      }
      downloadControllersRef.current.clear();
    };
  }, [selectedDataset?.id]);

  useEffect(() => {
    return () => {
      torrentCopyAbortRef.current?.abort();
      torrentCopyAbortRef.current = null;
    };
  }, [selectedDataset?.id, activeGateway]);

  const chainScoped = useMemo(
    () => (chainFilter === "all" ? datasets : datasets.filter((d) => d.chain === chainFilter)),
    [datasets, chainFilter],
  );
  const categories = useMemo(() => datasetCategories(chainScoped), [chainScoped]);
  const visible = useMemo(
    () => filterDatasets(datasets, { query, chain: chainFilter, category }),
    [datasets, query, chainFilter, category],
  );

  const inspectedFile: ModelFileEntry | null = useMemo(() => {
    if (!selectedDataset || !selectedFileName) return null;
    return selectedDataset.files.find((f) => f.filename === selectedFileName) ?? null;
  }, [selectedDataset, selectedFileName]);

  const handleQuickDownload = async (file: ModelFileEntry) => {
    if (file.noMediaPayload || downloadControllersRef.current.has(file.id)) return;
    const controller = new AbortController();
    downloadControllersRef.current.set(file.id, controller);
    setDownloadingIds((prev) => {
      const next = new Set(prev);
      next.add(file.id);
      return next;
    });
    setFailedDownloadIds((prev) => {
      if (!prev.has(file.id)) return prev;
      const next = new Set(prev);
      next.delete(file.id);
      return next;
    });
    try {
      const outcome = await downloadOnChainFile(file, {
        gateway: activeGateway,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (outcome.kind === "saved") {
        notify(`Saved ${file.filename} (SHA-256 verified)`, "success");
      } else {
        notify(`Opened gateway stream for ${file.filename}`, "info");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailedDownloadIds((prev) => {
        const next = new Set(prev);
        next.add(file.id);
        return next;
      });
      notify(error instanceof Error ? error.message : "Download failed", "error");
    } finally {
      if (downloadControllersRef.current.get(file.id) === controller) {
        downloadControllersRef.current.delete(file.id);
      }
      if (!controller.signal.aborted) {
        setDownloadingIds((prev) => {
          if (!prev.has(file.id)) return prev;
          const next = new Set(prev);
          next.delete(file.id);
          return next;
        });
      }
    }
  };

  const handleCopyTorrent = async (copyKey: string, file: ModelFileEntry) => {
    torrentCopyAbortRef.current?.abort();
    const controller = new AbortController();
    torrentCopyAbortRef.current = controller;
    try {
      const resolved = await resolveTorrentUrl(file, {
        gateway: activeGateway,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!resolved.available || !resolved.url) {
        notify(".torrent is unavailable on configured gateways; use direct /media/ download.", "info");
        return;
      }
      await copy(copyKey, resolved.url, ".torrent link");
    } catch {
      if (controller.signal.aborted) return;
      notify(".torrent is unavailable on configured gateways; use direct /media/ download.", "info");
    } finally {
      if (torrentCopyAbortRef.current === controller) torrentCopyAbortRef.current = null;
    }
  };

  if (selectedDataset) {
    const shareUrl =
      typeof window !== "undefined"
        ? buildShareUrl(
            { view: "datasets", repoId: selectedDataset.repoId, tab: "files", file: selectedFileName, search: "" },
            window.location.href,
          )
        : "";
    return (
      <div className="repo-page">
        <section className="repo-header">
          <div className="repo-header-inner">
            <div className="repo-breadcrumb-row">
              <button type="button" className="repo-back-link" onClick={onBack}>
                ← Back to Datasets
              </button>
            </div>

            <div className="repo-title-row">
              <div className="repo-identity">
                <OrgAvatar org={selectedDataset.org} size={22} />
                <h1 className="repo-h1">
                  <span className="repo-org">{selectedDataset.org}</span>
                  <span className="repo-slash">/</span>
                  <span className="repo-name">{selectedDataset.name}</span>
                </h1>
                <button
                  type="button"
                  className="icon-copy-btn"
                  onClick={() => void copy("ds-id", selectedDataset.repoId, "dataset ID")}
                  aria-label="Copy dataset ID"
                  title="Copy dataset ID"
                >
                  {copiedKey === "ds-id" ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                </button>
              </div>

              <div className="repo-header-pills">
                <button
                  type="button"
                  className="repo-action-btn"
                  onClick={() => void copy("ds-link", shareUrl, "dataset link")}
                >
                  {copiedKey === "ds-link" ? <CheckIcon size={13} /> : <LinkIcon size={13} />}
                  <span>{copiedKey === "ds-link" ? "Copied link" : "Copy link"}</span>
                </button>
                <span className={`repo-chain-pill chain-${selectedDataset.chain}`}>
                  <span className={`chain-dot chain-dot-${selectedDataset.chain}`} aria-hidden="true" />
                  <span>{selectedDataset.chain === "solana" ? "Solana IQ" : "BSC IQ"}</span>
                </span>
              </div>
            </div>

            <div className="repo-tag-row">
              <span className="repo-tag-pill">{selectedDataset.category}</span>
              <span className="repo-tag-pill mono-text">{formatBytes(selectedDataset.totalBytes)}</span>
              <span className="repo-tag-pill mono-text">
                {selectedDataset.files.length} {selectedDataset.files.length === 1 ? "file" : "files"}
              </span>
              <span className="repo-tag-pill">License: {selectedDataset.license}</span>
              <span className="repo-tag-pill tag-muted">
                {selectedDataset.origin === "live-board" ? "Live board archive" : "Curated dataset"}
              </span>
              {selectedDataset.verified && (
                <span className="repo-tag-pill tag-verified">
                  <ShieldCheckIcon size={13} />
                  <span>SHA-256 recorded</span>
                </span>
              )}
            </div>
          </div>
        </section>

        <div className="repo-body">
          <div className="dataset-detail-summary">
            <p>{selectedDataset.summary}</p>
            {selectedDataset.updatedAt && (
              <span className="mono-text dataset-detail-time">
                Block time: {formatUtcDate(selectedDataset.updatedAt)} ({formatRelativeTime(selectedDataset.updatedAt)})
              </span>
            )}
          </div>

          <div className="files-tree-card">
            <div className="files-commit-header">
              <div className="commit-left">
                <OrgAvatar org={selectedDataset.org} size={18} />
                <span className="commit-message">
                  Click any file row to inspect pointers or verify its SHA-256 live against the IQ Gateway.
                </span>
              </div>
              <span className="commit-time mono-text">{formatExactBytes(selectedDataset.totalBytes)}</span>
            </div>

            <div tabIndex={0} role="region" aria-label="Dataset files" className="table-wrapper">
              <table className="hf-files-table">
                <thead>
                  <tr>
                    <th scope="col">File</th>
                    <th scope="col">Size</th>
                    <th scope="col">On-chain tx</th>
                    <th scope="col">SHA-256 &amp; Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedDataset.files.map((file) => {
                    const torrentUrl = fileTorrentUrl(file);
                    const explorerUrl = buildExplorerTxUrl(file.sourceSig, file.chain);
                    return (
                      <tr key={file.id} className="file-row-clickable">
                        <th scope="row" className="file-name-cell">
                          <div className="file-name-wrap">
                            <FileIcon size={14} />
                            <button
                              type="button"
                              className="file-name-btn mono-text"
                              onClick={() => onSelectFile(file.filename)}
                            >
                              {file.filename}
                            </button>
                            <span className="file-role-tag">{file.role}</span>
                          </div>
                        </th>
                        <td className="file-size-cell">
                          <div className="file-size-stack">
                            <span className="mono-text">{formatBytes(file.bytes)}</span>
                            <span className="file-exact-bytes mono-text">{formatExactBytes(file.bytes)}</span>
                          </div>
                        </td>
                        <td className="file-storage-cell">
                          <span className="iq-xet-badge">IQ</span>
                          <a
                            href={explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tx-mini-link mono-text"
                            title={file.sourceSig}
                          >
                            {shortHash(file.sourceSig, 6, 4)}
                          </a>
                        </td>
                        <td className="file-actions-cell">
                          <div className="file-actions-row">
                            <button
                              type="button"
                              className="file-icon-action"
                              onClick={() => onSelectFile(file.filename)}
                            >
                              <ShieldCheckIcon size={12} />
                              <span>Inspect</span>
                            </button>
                            {file.sha256 && (
                              <button
                                type="button"
                                className="sha-copy-pill mono-text"
                                onClick={() => void copy(`ds-sha-${file.id}`, file.sha256, "SHA-256")}
                              >
                                {copiedKey === `ds-sha-${file.id}` ? (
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
                            )}
                            {!file.noMediaPayload ? (
                              <button
                                type="button"
                                className="file-icon-action"
                                disabled={downloadingIds.has(file.id)}
                                onClick={() => void handleQuickDownload(file)}
                              >
                                <DownloadIcon size={13} />
                                <span>
                                  {downloadingIds.has(file.id)
                                    ? "Downloading..."
                                    : failedDownloadIds.has(file.id)
                                      ? "Retry"
                                      : "Download"}
                                </span>
                              </button>
                            ) : (
                              <a
                                href={buildGatewayViewUrl(file.manifestSig ?? file.sourceSig, file.chain, activeGateway)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="file-icon-action"
                              >
                                <span>/view/</span>
                                <ExternalLinkIcon size={11} />
                              </a>
                            )}
                            {torrentUrl && (
                              <button
                                type="button"
                                className="file-icon-action"
                                onClick={() => void handleCopyTorrent(`ds-tor-${file.id}`, file)}
                              >
                                {copiedKey === `ds-tor-${file.id}` ? "Copied .torrent" : "Copy .torrent"}
                              </button>
                            )}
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

        <FileInspector
          file={inspectedFile}
          repoId={selectedDataset.repoId}
          activeGateway={activeGateway}
          onClose={() => onSelectFile(null)}
        />
      </div>
    );
  }

  return (
    <section className="section-container" aria-label="On-chain datasets and archives">
      <div className="section-header-row">
        <div>
          <h1 className="section-title">
            <DatabaseIcon size={20} />
            <span>Datasets</span>
            <span className="catalog-count">{visible.length}</span>
          </h1>
          <p className="section-subtitle">
            Voice embeddings, tokenizers, and live non-model archives indexed from the shared IQ board.
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => onOpenUpload(chainFilter === "bsc" ? "bsc" : "solana")}
        >
          <PlusIcon size={13} />
          <span>Prepare archive</span>
        </button>
      </div>

      {categories.length > 1 && (
        <div className="dataset-category-bar" role="group" aria-label="Filter datasets by category">
          <button
            type="button"
            className={`hf-filter-pill${category === null ? " is-selected" : ""}`}
            aria-pressed={category === null}
            onClick={() => setCategory(null)}
          >
            <span className="pill-label">All</span>
            <span className="pill-count">{chainScoped.length}</span>
          </button>
          {categories.map((item) => {
            const active = category === item.label;
            return (
              <button
                key={item.label}
                type="button"
                className={`hf-filter-pill${active ? " is-selected" : ""}`}
                aria-pressed={active}
                onClick={() => setCategory(active ? null : item.label)}
              >
                <span className="pill-label">{item.label}</span>
                <span className="pill-count">{item.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="empty-catalog-card">
          <h2 className="empty-catalog-title">
            {chainFilter === "bsc" ? "No datasets indexed on BSC IQ yet" : "No matching datasets or archives"}
          </h2>
          <p className="empty-catalog-desc">
            {chainFilter === "bsc"
              ? "Live BSC table iq6900-codein-feed-v1 / global-feed currently has 0 dataset rows. Switch to All/Solana or prepare a new BSC archive."
              : "Clear the active category or search query to see all curated datasets and live board archives."}
          </p>
          <div className="empty-catalog-actions">
            <button
              type="button"
              className="btn-primary-amber"
              onClick={() => onOpenUpload(chainFilter === "bsc" ? "bsc" : "solana")}
            >
              Prepare new upload
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setCategory(null);
                onResetFilters();
              }}
            >
              Show all datasets
            </button>
          </div>
        </div>
      ) : (
        <div className="datasets-grid">
          {visible.map((ds) => {
            const firstFile = ds.files[0]!;
            const torrentUrl = fileTorrentUrl(firstFile);
            return (
              <article key={ds.id} className="dataset-card">
                <div className="dataset-card-top">
                  <button
                    type="button"
                    className="dataset-card-title-btn"
                    onClick={() => onSelectDataset(ds)}
                  >
                    <OrgAvatar org={ds.org} size={18} />
                    <span className="dataset-card-id mono-text">{ds.repoId}</span>
                  </button>
                  <div className="dataset-card-badges">
                    <span className="file-role-tag">
                      {ds.origin === "live-board" ? "Live board" : "Curated"}
                    </span>
                    <span className={`mini-chain-badge chain-${ds.chain}`}>
                      <span className={`chain-dot chain-dot-${ds.chain}`} aria-hidden="true" />
                      <span>{ds.chain === "solana" ? "Solana IQ" : "BSC IQ"}</span>
                    </span>
                  </div>
                </div>

                <p className="dataset-card-summary">{ds.summary}</p>

                <div className="dataset-card-meta">
                  <span>{ds.category}</span>
                  <span className="meta-dot" aria-hidden="true">·</span>
                  <span className="mono-text">{formatBytes(ds.totalBytes)}</span>
                  <span className="meta-dot" aria-hidden="true">·</span>
                  <span>
                    {ds.files.length} {ds.files.length === 1 ? "file" : "files"}
                  </span>
                  {ds.updatedAt && (
                    <>
                      <span className="meta-dot" aria-hidden="true">·</span>
                      <span>{formatRelativeTime(ds.updatedAt)}</span>
                    </>
                  )}
                  {ds.verified && (
                    <>
                      <span className="meta-dot" aria-hidden="true">·</span>
                      <span className="meta-verified-inline">
                        <ShieldCheckIcon size={12} />
                        <span>SHA-256</span>
                      </span>
                    </>
                  )}
                </div>

                <div className="dataset-card-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onSelectDataset(ds)}
                  >
                    <FileIcon size={13} />
                    <span>Browse {ds.files.length === 1 ? "file" : `${ds.files.length} files`}</span>
                  </button>
                  {torrentUrl && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => void handleCopyTorrent(`card-tor-${ds.id}`, firstFile)}
                    >
                      {copiedKey === `card-tor-${ds.id}` ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                      <span>{copiedKey === `card-tor-${ds.id}` ? "Copied" : "Copy .torrent"}</span>
                    </button>
                  )}
                  <a
                    href={buildExplorerTxUrl(firstFile.sourceSig, firstFile.chain)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary btn-sm"
                  >
                    <span>{ds.chain === "solana" ? "Solscan" : "BscScan"}</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
