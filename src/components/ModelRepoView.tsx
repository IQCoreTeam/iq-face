import { useEffect, useMemo, useRef, useState } from "react";
import { TASK_METADATA } from "../data/verified-catalog.ts";
import { estimateSolanaIqCost } from "../lib/cost-estimator.ts";
import { downloadOnChainFile } from "../lib/download.ts";
import {
  resolveMediaUrl,
  resolveTorrentUrl,
  type MediaResolution,
  type TorrentResolution,
} from "../lib/gateway.ts";
import {
  BSC_DB_ROOT,
  BSC_IQ_CONTRACT,
  BSC_TABLE_NAME,
  buildBscAddressUrl,
  buildExplorerTxUrl,
  buildGatewayTableUrl,
  buildGatewayViewUrl,
  buildSolscanAccountUrl,
  buildWebSeedMagnetUri,
  DEFAULT_GATEWAY,
  fileTorrentUrl,
  formatBytes,
  formatExactBytes,
  formatRelativeTime,
  formatUtcDate,
  GATEWAY_POOL,
  gatewayHost,
  shortHash,
  SOLANA_BOARD_PDA,
} from "../lib/links.ts";
import { buildShareUrl } from "../lib/routing.ts";
import type { ModelFileEntry, ModelRepo, RepoTab } from "../types.ts";
import { FileInspector } from "./FileInspector.tsx";
import {
  BranchIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  HeartIcon,
  LinkIcon,
  OrgAvatar,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  TaskIcon,
} from "./Icons.tsx";
import { useCopyState, useToast } from "./Toast.tsx";

interface ModelRepoViewProps {
  readonly repo: ModelRepo;
  readonly activeTab: RepoTab;
  readonly selectedFileName: string | null;
  readonly activeGateway?: string;
  readonly isLiked: boolean;
  readonly onTabChange: (tab: RepoTab) => void;
  readonly onSelectFile: (filename: string | null) => void;
  readonly onToggleLike: (repoId: string) => void;
  readonly onBack: () => void;
  readonly onOpenUploadForRepo: (repo: ModelRepo) => void;
}

const UNAVAILABLE_MEDIA: MediaResolution = {
  available: false,
  url: null,
  gateway: null,
  failedOver: false,
  contentLength: null,
  gatewayDigest: null,
};

const UNAVAILABLE_TORRENT: TorrentResolution = {
  available: false,
  url: null,
  gateway: null,
  failedOver: false,
};

const REPO_TABS: readonly { id: RepoTab; label: string }[] = [
  { id: "card", label: "Model card" },
  { id: "files", label: "Files and versions" },
  { id: "proof", label: "On-chain Proof" },
];

export function ModelRepoView({
  repo,
  activeTab,
  selectedFileName,
  activeGateway = DEFAULT_GATEWAY,
  isLiked,
  onTabChange,
  onSelectFile,
  onToggleLike,
  onBack,
  onOpenUploadForRepo,
}: ModelRepoViewProps) {
  const [fileFilter, setFileFilter] = useState("");
  const [snippetTab, setSnippetTab] = useState<"js" | "curl" | "torrent">("curl");
  const [popoverTab, setPopoverTab] = useState<"curl" | "js" | "torrent">("curl");
  const [useModelOpen, setUseModelOpen] = useState(false);
  const [downloadingIds, setDownloadingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failedDownloadIds, setFailedDownloadIds] = useState<ReadonlySet<string>>(() => new Set());
  const [primaryMediaState, setPrimaryMediaState] = useState<"checking" | MediaResolution>("checking");
  const [primaryTorrentState, setPrimaryTorrentState] = useState<"checking" | TorrentResolution>("checking");
  const [primaryTorrentMediaState, setPrimaryTorrentMediaState] = useState<"checking" | MediaResolution>("checking");
  const [proofMediaMap, setProofMediaMap] = useState<Record<string, "checking" | MediaResolution>>({});
  const [proofTorrentMap, setProofTorrentMap] = useState<Record<string, "checking" | TorrentResolution>>({});
  const torrentCacheRef = useRef(new Map<string, TorrentResolution>());
  const downloadControllersRef = useRef(new Map<string, AbortController>());
  const snippetAbortRef = useRef<AbortController | null>(null);
  const torrentCopyAbortRef = useRef<AbortController | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const popoverRef = useRef<HTMLDivElement>(null);
  const { notify } = useToast();
  const { copiedKey, copy } = useCopyState();

  useEffect(() => {
    setFileFilter("");
    setUseModelOpen(false);
    setDownloadingIds(new Set());
    setFailedDownloadIds(new Set());
    return () => {
      for (const controller of downloadControllersRef.current.values()) {
        controller.abort();
      }
      downloadControllersRef.current.clear();
    };
  }, [repo.id]);

  useEffect(() => {
    return () => {
      snippetAbortRef.current?.abort();
      snippetAbortRef.current = null;
      torrentCopyAbortRef.current?.abort();
      torrentCopyAbortRef.current = null;
    };
  }, [repo.id, activeGateway]);

  useEffect(() => {
    if (!useModelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUseModelOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setUseModelOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [useModelOpen]);

  const inspectedFile = useMemo(
    () => (selectedFileName ? repo.files.find((f) => f.filename === selectedFileName) ?? null : null),
    [repo.files, selectedFileName],
  );

  const taskMeta = TASK_METADATA[repo.task];
  const primaryFile: ModelFileEntry = repo.files[0]!;
  const primaryTorrentFile = useMemo(
    () => repo.files.find((f) => fileTorrentUrl(f) !== null) ?? null,
    [repo.files],
  );

  useEffect(() => {
    if (primaryFile.noMediaPayload) {
      setPrimaryMediaState(UNAVAILABLE_MEDIA);
      return;
    }
    const controller = new AbortController();
    setPrimaryMediaState("checking");
    void resolveMediaUrl(primaryFile, { gateway: activeGateway, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setPrimaryMediaState(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPrimaryMediaState(UNAVAILABLE_MEDIA);
        }
      });
    return () => controller.abort();
  }, [primaryFile, activeGateway]);

  useEffect(() => {
    if (!primaryTorrentFile) {
      setPrimaryTorrentState(UNAVAILABLE_TORRENT);
      return;
    }
    const controller = new AbortController();
    setPrimaryTorrentState("checking");
    void resolveTorrentUrl(primaryTorrentFile, { gateway: activeGateway, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setPrimaryTorrentState(res);
          if (res.available && primaryTorrentFile.manifestSig) {
            torrentCacheRef.current.set(`${activeGateway}::${primaryTorrentFile.manifestSig}`, res);
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPrimaryTorrentState(UNAVAILABLE_TORRENT);
        }
      });
    return () => controller.abort();
  }, [primaryTorrentFile, activeGateway]);

  useEffect(() => {
    if (!primaryTorrentFile || primaryTorrentFile.id === primaryFile.id || primaryTorrentFile.noMediaPayload) {
      setPrimaryTorrentMediaState(UNAVAILABLE_MEDIA);
      return;
    }
    const controller = new AbortController();
    setPrimaryTorrentMediaState("checking");
    void resolveMediaUrl(primaryTorrentFile, { gateway: activeGateway, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setPrimaryTorrentMediaState(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPrimaryTorrentMediaState(UNAVAILABLE_MEDIA);
        }
      });
    return () => controller.abort();
  }, [primaryTorrentFile, primaryFile.id, activeGateway]);

  useEffect(() => {
    if (activeTab !== "proof") return;
    const controller = new AbortController();
    const initialMedia: Record<string, "checking" | MediaResolution> = {};
    const initialTorrent: Record<string, "checking" | TorrentResolution> = {};
    for (const file of repo.files) {
      initialMedia[file.id] = file.noMediaPayload ? UNAVAILABLE_MEDIA : "checking";
      initialTorrent[file.id] = fileTorrentUrl(file) ? "checking" : UNAVAILABLE_TORRENT;
    }
    setProofMediaMap(initialMedia);
    setProofTorrentMap(initialTorrent);

    void Promise.all(
      repo.files.map(async (file) => {
        if (!file.noMediaPayload) {
          const media = await resolveMediaUrl(file, {
            gateway: activeGateway,
            signal: controller.signal,
          }).catch(() => UNAVAILABLE_MEDIA);
          if (!controller.signal.aborted) {
            setProofMediaMap((prev) => ({ ...prev, [file.id]: media }));
          }
        }
        if (fileTorrentUrl(file)) {
          const tor = await resolveTorrentUrl(file, {
            gateway: activeGateway,
            signal: controller.signal,
          }).catch(() => UNAVAILABLE_TORRENT);
          if (!controller.signal.aborted) {
            setProofTorrentMap((prev) => ({ ...prev, [file.id]: tor }));
            if (tor.available && file.manifestSig) {
              torrentCacheRef.current.set(`${activeGateway}::${file.manifestSig}`, tor);
            }
          }
        }
      }),
    );

    return () => controller.abort();
  }, [activeTab, repo.files, activeGateway]);

  const resolvedPrimaryMedia =
    primaryMediaState !== "checking" && primaryMediaState.available ? primaryMediaState : null;
  const resolvedPrimaryTorrent =
    primaryTorrentState !== "checking" && primaryTorrentState.available ? primaryTorrentState : null;
  const effectiveTorrentMediaState =
    primaryTorrentFile && primaryTorrentFile.id === primaryFile.id
      ? primaryMediaState
      : primaryTorrentMediaState;
  const resolvedTorrentMedia =
    effectiveTorrentMediaState !== "checking" && effectiveTorrentMediaState.available
      ? effectiveTorrentMediaState
      : null;
  const primaryMediaUrl = resolvedPrimaryMedia?.url ?? null;
  const primaryTorrentUrl = resolvedPrimaryTorrent?.url ?? null;
  const primaryMagnetUri =
    primaryTorrentFile && resolvedTorrentMedia?.gateway
      ? buildWebSeedMagnetUri(
          primaryTorrentFile,
          resolvedTorrentMedia.gateway,
          resolvedPrimaryTorrent?.gateway ?? null,
        )
      : null;
  const fallbackGateways = useMemo(
    () => GATEWAY_POOL.filter((gw) => gw !== activeGateway),
    [activeGateway],
  );
  const solStorageEstimate = useMemo(
    () =>
      estimateSolanaIqCost(
        repo.files.map((f) => f.bytes),
        { includeBurnerSetup: false, includePublisherFee: false },
      ),
    [repo.files],
  );

  const filteredFiles = repo.files.filter((file) => {
    const q = fileFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      file.filename.toLowerCase().includes(q) ||
      file.role.toLowerCase().includes(q) ||
      file.sha256.toLowerCase().includes(q)
    );
  });

  const buildSnippets = (
    mediaUrl: string | null,
    torrentUrl: string | null,
    magnetUri: string | null,
  ) => {
    const resolvedUrl =
      mediaUrl ??
      (primaryMediaState === "checking"
        ? "<resolving-verified-gateway-url>"
        : "<no-serving-gateway-available>");
    const js = `// Fetch and verify ${primaryFile.filename} directly from the IQ Gateway
const WEIGHTS_URL = "${resolvedUrl}";
const EXPECTED_SHA256 = "${primaryFile.sha256}";

const res = await fetch(WEIGHTS_URL);
if (res.status !== 200) throw new Error(\`Gateway HTTP \${res.status}\`);
const bytes = new Uint8Array(await res.arrayBuffer());

const digestBuf = await crypto.subtle.digest("SHA-256", bytes);
const digestHex = [...new Uint8Array(digestBuf)]
  .map((b) => b.toString(16).padStart(2, "0"))
  .join("");
if (digestHex !== EXPECTED_SHA256) throw new Error("SHA-256 mismatch");
console.log("Verified", "${primaryFile.filename}", bytes.byteLength, "bytes");`;

    const curl = `# Direct HTTP Range download from IQ Gateway
curl -fL -o "${primaryFile.filename}" \\
  "${resolvedUrl}"

# Verify SHA-256
echo "${primaryFile.sha256}  ${primaryFile.filename}" | shasum -a 256 -c`;

    const torrent =
      primaryTorrentFile && torrentUrl && magnetUri
        ? `# Download BitTorrent v1 .torrent with IQ Gateway HTTP WebSeed
curl -fL -o "${primaryTorrentFile.filename}.torrent" \\
  "${torrentUrl}"

# Or pull directly in aria2c / qBittorrent / Transmission
aria2c "${magnetUri}"`
        : `# Multi-connection HTTP Range download from IQ Gateway
aria2c -x 8 -s 8 -o "${primaryFile.filename}" "${resolvedUrl}"`;

    return { js, curl, torrent };
  };

  const snippets = buildSnippets(primaryMediaUrl, primaryTorrentUrl, primaryMagnetUri);
  const activeSnippet = snippets[snippetTab];
  const activePopoverSnippet = snippets[popoverTab];

  const handleCopySnippet = async (copyKey: string, tab: "js" | "curl" | "torrent") => {
    snippetAbortRef.current?.abort();
    const controller = new AbortController();
    snippetAbortRef.current = controller;
    const targetPrimary = primaryFile;
    const targetTorrent = primaryTorrentFile;
    const targetGateway = activeGateway;

    const ensurePrimaryMedia = async (): Promise<MediaResolution> => {
      if (resolvedPrimaryMedia) return resolvedPrimaryMedia;
      if (targetPrimary.noMediaPayload) return UNAVAILABLE_MEDIA;
      const res = await resolveMediaUrl(targetPrimary, {
        gateway: targetGateway,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setPrimaryMediaState(res);
      return res;
    };

    try {
      let mediaRes: MediaResolution | null = resolvedPrimaryMedia;

      if (tab === "torrent" && targetTorrent) {
        const torRes =
          resolvedPrimaryTorrent ??
          (await resolveTorrentUrl(targetTorrent, {
            gateway: targetGateway,
            signal: controller.signal,
          }));
        if (controller.signal.aborted) return;
        setPrimaryTorrentState(torRes);
        if (torRes.available && targetTorrent.manifestSig) {
          torrentCacheRef.current.set(`${targetGateway}::${targetTorrent.manifestSig}`, torRes);
        }

        let torMediaRes: MediaResolution;
        if (targetTorrent.id === targetPrimary.id) {
          torMediaRes = await ensurePrimaryMedia();
          mediaRes = torMediaRes;
        } else if (resolvedTorrentMedia) {
          torMediaRes = resolvedTorrentMedia;
        } else if (targetTorrent.noMediaPayload) {
          torMediaRes = UNAVAILABLE_MEDIA;
        } else {
          torMediaRes = await resolveMediaUrl(targetTorrent, {
            gateway: targetGateway,
            signal: controller.signal,
          });
          if (!controller.signal.aborted) setPrimaryTorrentMediaState(torMediaRes);
        }
        if (controller.signal.aborted) return;

        const torrentUrl = torRes.available ? torRes.url : null;
        const magnetUri =
          torMediaRes.available && torMediaRes.gateway
            ? buildWebSeedMagnetUri(
                targetTorrent,
                torMediaRes.gateway,
                torRes.available ? torRes.gateway : null,
              )
            : null;
        if (torrentUrl && magnetUri) {
          const fresh = buildSnippets(mediaRes?.url ?? primaryMediaUrl, torrentUrl, magnetUri).torrent;
          await copy(copyKey, fresh, "torrent snippet");
          return;
        }
      }

      if (!mediaRes) {
        mediaRes = await ensurePrimaryMedia();
        if (controller.signal.aborted) return;
      }
      if (!mediaRes.available || !mediaRes.url) {
        notify("No configured gateway can currently serve /media/ for this file. Retry shortly.", "error");
        return;
      }

      const fresh = buildSnippets(mediaRes.url, null, null)[tab];
      await copy(copyKey, fresh, `${tab} snippet`);
    } catch {
      if (controller.signal.aborted) return;
      notify("No configured gateway can currently serve /media/ for this file. Retry shortly.", "error");
    } finally {
      if (snippetAbortRef.current === controller) snippetAbortRef.current = null;
    }
  };

  const handleCopyFileTorrent = async (copyKey: string, file: ModelFileEntry) => {
    const cacheKey = file.manifestSig ? `${activeGateway}::${file.manifestSig}` : null;
    const cached = cacheKey ? torrentCacheRef.current.get(cacheKey) : undefined;
    if (cached?.available && cached.url) {
      await copy(copyKey, cached.url, ".torrent link");
      return;
    }
    torrentCopyAbortRef.current?.abort();
    const controller = new AbortController();
    torrentCopyAbortRef.current = controller;
    try {
      const resolved = await resolveTorrentUrl(file, {
        gateway: activeGateway,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (resolved.available && resolved.url) {
        if (cacheKey) torrentCacheRef.current.set(cacheKey, resolved);
        await copy(copyKey, resolved.url, ".torrent link");
        return;
      }
      notify(`.torrent for ${file.filename} is unavailable on configured gateways; use direct /media/ download.`, "info");
    } catch {
      if (controller.signal.aborted) return;
      notify(`.torrent for ${file.filename} is unavailable on configured gateways; use direct /media/ download.`, "info");
    } finally {
      if (torrentCopyAbortRef.current === controller) torrentCopyAbortRef.current = null;
    }
  };

  const shareUrl =
    typeof window !== "undefined"
      ? buildShareUrl(
          { view: "models", repoId: repo.repoId, tab: activeTab, file: selectedFileName, search: "" },
          window.location.href,
        )
      : "";

  const handleDownloadFile = async (file: ModelFileEntry) => {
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

  const canDownloadPrimary = repo.files.length === 1 && !primaryFile.noMediaPayload;

  const handlePrimaryDownload = () => {
    if (canDownloadPrimary) {
      void handleDownloadFile(primaryFile);
    } else {
      onTabChange("files");
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % REPO_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + REPO_TABS.length) % REPO_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = REPO_TABS.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = REPO_TABS[nextIndex]!;
      onTabChange(targetTab.id);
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
              <OrgAvatar org={repo.org} size={24} />
              <h1 className="repo-h1">
                <span className="repo-org">{repo.org}</span>
                <span className="repo-slash">/</span>
                <span className="repo-name">{repo.name}</span>
              </h1>
              <button
                type="button"
                className="icon-copy-btn"
                onClick={() => void copy("repo-id", repo.repoId, "repository ID")}
                aria-label="Copy repository ID"
                title="Copy repository ID"
              >
                {copiedKey === "repo-id" ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              </button>
            </div>

            <div className="repo-header-pills">
              <button
                type="button"
                className="repo-action-btn"
                onClick={() => void copy("repo-link", shareUrl, "shareable link")}
              >
                {copiedKey === "repo-link" ? <CheckIcon size={13} /> : <LinkIcon size={13} />}
                <span>{copiedKey === "repo-link" ? "Copied link" : "Copy link"}</span>
              </button>

              <button
                type="button"
                className={`repo-like-btn${isLiked ? " is-liked" : ""}`}
                aria-pressed={isLiked}
                onClick={() => onToggleLike(repo.repoId)}
              >
                <HeartIcon size={13} filled={isLiked} />
                <span>{isLiked ? "Liked" : "Like"}</span>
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
                    onClick={() => onTabChange(tab.id)}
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
              <button
                type="button"
                className="repo-run-cta"
                onClick={handlePrimaryDownload}
                disabled={canDownloadPrimary && downloadingIds.has(primaryFile.id)}
              >
                <DownloadIcon size={14} />
                <span>
                  {canDownloadPrimary && downloadingIds.has(primaryFile.id)
                    ? "Downloading..."
                    : canDownloadPrimary
                      ? failedDownloadIds.has(primaryFile.id)
                        ? "Retry download"
                        : "Download weights"
                      : `Files (${repo.files.length})`}
                </span>
              </button>

              {primaryTorrentUrl && (
                <button
                  type="button"
                  className="repo-action-btn"
                  onClick={() => void copy("torrent-link", primaryTorrentUrl, ".torrent link")}
                >
                  {copiedKey === "torrent-link" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                  <span>{copiedKey === "torrent-link" ? "Copied .torrent" : "Copy .torrent"}</span>
                </button>
              )}

              <div className="use-model-wrap" ref={popoverRef}>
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
                  <div className="use-model-popover" role="dialog" aria-label={`Use ${repo.name}`}>
                    <div className="use-model-header">
                      <strong>Fetch {repo.name}</strong>
                      <button
                        type="button"
                        className="popover-close-btn"
                        onClick={() => setUseModelOpen(false)}
                      >
                        Close
                      </button>
                    </div>
                    <div className="popover-tabs" role="tablist" aria-label="Snippet format">
                      {(
                        [
                          { id: "curl", label: "curl" },
                          { id: "js", label: "JS fetch" },
                          { id: "torrent", label: "aria2c / WebSeed" },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={popoverTab === tab.id}
                          className={`snippet-tab-btn${popoverTab === tab.id ? " is-active" : ""}`}
                          onClick={() => setPopoverTab(tab.id)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <pre className="mini-code-block">{activePopoverSnippet}</pre>
                    <div className="use-model-actions">
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => void handleCopySnippet(`popover-${popoverTab}`, popoverTab)}
                      >
                        {copiedKey === `popover-${popoverTab}` ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                        <span>{copiedKey === `popover-${popoverTab}` ? "Copied" : "Copy snippet"}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setUseModelOpen(false);
                          onTabChange("files");
                        }}
                      >
                        Browse {repo.files.length} {repo.files.length === 1 ? "file" : "files"}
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
                  Stored on{" "}
                  <strong>{repo.chain === "solana" ? "Solana Mainnet" : "BNB Smart Chain"}</strong>{" "}
                  via IQ Code-In. Indexed on board PDA{" "}
                  <code className="inline-mono">{shortHash(SOLANA_BOARD_PDA, 8, 6)}</code> and
                  served over HTTP Range from{" "}
                  <code className="inline-mono">{gatewayHost(activeGateway)}</code> with multi-gateway
                  failover.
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
                    <span className="readme-stat-label">Files</span>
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
                <h2>Specification</h2>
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
                    <span className="spec-k">Runtime</span>
                    <span className="spec-v">{repo.runtimeEngine}</span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Device Tier</span>
                    <span className="spec-v">
                      {repo.deviceTier === "phone-desktop"
                        ? "Phone + Desktop"
                        : "Desktop recommended"}
                    </span>
                  </div>
                  <div className="spec-kv">
                    <span className="spec-k">Storage Chunks</span>
                    <span className="spec-v mono-text">
                      {solStorageEstimate.chunkCount.toLocaleString("en-US")} txv1 chunks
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
                  <h2>Quick Start</h2>
                  <div className="snippet-tabs" role="tablist" aria-label="Code snippet format">
                    {(
                      [
                        { id: "curl", label: "curl" },
                        { id: "js", label: "JavaScript" },
                        { id: "torrent", label: "aria2c / WebSeed" },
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
                      onClick={() => void handleCopySnippet(`snippet-${snippetTab}`, snippetTab)}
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
                <div className="side-muted-label">On-chain record</div>
                <div className="side-big-stat mono-text">{formatBytes(repo.totalBytes)}</div>
                <dl className="side-facts-dl">
                  <div>
                    <dt>Exact bytes</dt>
                    <dd className="mono-text">{formatExactBytes(repo.totalBytes)}</dd>
                  </div>
                  <div>
                    <dt>Artifacts</dt>
                    <dd className="mono-text">
                      {repo.files.length} {repo.files.length === 1 ? "file" : "files"} ({solStorageEstimate.chunkCount.toLocaleString("en-US")} chunks)
                    </dd>
                  </div>
                  <div>
                    <dt>Last block</dt>
                    <dd className="mono-text">{formatUtcDate(repo.updatedAt)}</dd>
                  </div>
                </dl>
                <button
                  type="button"
                  className="side-inline-link-btn"
                  onClick={() => onTabChange("proof")}
                >
                  ↗ Inspect on-chain proofs
                </button>
              </div>

              <div className="repo-side-card">
                <h3 className="side-card-title">
                  <span>{repo.format} Weights</span>
                </h3>
                <div className="side-pill-grid">
                  <div className="side-metric-pill">
                    <span className="side-metric-k">Parameters</span>
                    <span className="side-metric-v mono-text">{repo.paramLabel}</span>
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
                  onClick={() => onTabChange("files")}
                >
                  ↗ Files and versions ({repo.files.length})
                </button>
              </div>

              <div className="repo-side-card">
                <h3 className="side-card-title">
                  <span>Local Runtime</span>
                </h3>
                <div className="side-runtime-task">
                  <TaskIcon task={repo.task} />
                  <span>{repo.taskLabel}</span>
                </div>
                <p className="side-card-caption">{repo.runtimeEngine}</p>
                <div className="side-runtime-pills">
                  {repo.apps.map((app) => (
                    <span key={app} className="file-role-tag">
                      {app}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm side-full-btn"
                  onClick={() => setUseModelOpen(true)}
                >
                  Copy fetch / verify command
                </button>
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
                          onTabChange("files");
                          onSelectFile(file.filename);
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
                  <span>Add file</span>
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
                    IQ Code-In v7 index ({repo.files.length}{" "}
                    {repo.files.length === 1 ? "file" : "files"}). Click any file to inspect or verify SHA-256 live.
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
                      <th scope="col">SHA-256 &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFiles.map((file) => {
                      const explorerUrl = buildExplorerTxUrl(file.sourceSig, file.chain);
                      const hasTorrentManifest = fileTorrentUrl(file) !== null;
                      const isRowDownloading = downloadingIds.has(file.id);
                      const isRowFailed = failedDownloadIds.has(file.id);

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
                          <td className="file-size-cell" data-label="Size">
                            <div className="file-size-stack">
                              <span className="mono-text">{formatBytes(file.bytes)}</span>
                              <span className="file-exact-bytes mono-text">
                                {formatExactBytes(file.bytes)}
                              </span>
                            </div>
                          </td>
                          <td className="file-storage-cell" data-label="Storage">
                            <span className="iq-xet-badge" title="Stored on IQ Code-In">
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
                                className="file-icon-action"
                                onClick={() => onSelectFile(file.filename)}
                                title="Inspect pointers and verify SHA-256 live"
                              >
                                <ShieldCheckIcon size={12} />
                                <span>Inspect</span>
                              </button>

                              <button
                                type="button"
                                className="sha-copy-pill mono-text"
                                title={`Copy SHA-256: ${file.sha256}`}
                                onClick={() => void copy(`sha-${file.id}`, file.sha256, "SHA-256")}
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

                              {!file.noMediaPayload ? (
                                <button
                                  type="button"
                                  className="file-icon-action"
                                  onClick={() => void handleDownloadFile(file)}
                                  disabled={isRowDownloading}
                                  title="Download from IQ Gateway"
                                >
                                  <DownloadIcon size={13} />
                                  <span>
                                    {isRowDownloading
                                      ? "Downloading..."
                                      : isRowFailed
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

                              {hasTorrentManifest && (
                                <button
                                  type="button"
                                  className="file-icon-action"
                                  onClick={() => void handleCopyFileTorrent(`tor-${file.id}`, file)}
                                  title="Resolve and copy .torrent WebSeed URL for this file"
                                >
                                  <span>{copiedKey === `tor-${file.id}` ? "Copied .torrent" : "Copy .torrent"}</span>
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
        )}

        {activeTab === "proof" && (
          <div
            role="tabpanel"
            aria-labelledby="repo-tab-proof"
            className="repo-proof-panel"
          >
            <div className="proof-grid">
              <section className="proof-card">
                <h2 className="proof-card-title">On-Chain Registry &amp; Gateway Pointers</h2>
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
                    <dt>Active IQ Gateway</dt>
                    <dd className="mono-text break-all">
                      <a
                        href={buildGatewayTableUrl(repo.chain, activeGateway)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="proof-link"
                      >
                        {activeGateway}
                      </a>
                    </dd>
                  </div>
                  {fallbackGateways.length > 0 && (
                    <div className="proof-dl-row">
                      <dt>Fallback Gateways</dt>
                      <dd className="mono-text break-all">{fallbackGateways.join(", ")}</dd>
                    </div>
                  )}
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
                <h2 className="proof-card-title">Storage Summary</h2>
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
                    <span className="proof-stat-label">Latest Block Time</span>
                    <span className="proof-stat-value mono-text">{formatUtcDate(repo.updatedAt)}</span>
                  </div>
                </div>
                <p className="proof-footnote">
                  Payloads reconstruct deterministically from validator history and can be checked
                  against their SHA-256 digest live in this browser.
                </p>
              </section>
            </div>

            <section className="proof-card">
              <h2 className="proof-card-title">
                Per-File Cryptographic Proofs ({repo.files.length})
              </h2>
              <div className="proof-files-list">
                {repo.files.map((file) => {
                  const hasTorrentManifest = fileTorrentUrl(file) !== null;
                  const mediaEntry = proofMediaMap[file.id] ?? "checking";
                  const resolvedMedia = mediaEntry !== "checking" && mediaEntry.available ? mediaEntry : null;
                  const torrentEntry = proofTorrentMap[file.id] ?? (hasTorrentManifest ? "checking" : null);
                  const resolvedTorrent =
                    torrentEntry && torrentEntry !== "checking" && torrentEntry.available ? torrentEntry : null;
                  return (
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
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => {
                            onTabChange("files");
                            onSelectFile(file.filename);
                          }}
                        >
                          <ShieldCheckIcon size={12} />
                          <span>Verify SHA-256 live</span>
                        </button>
                        {!file.noMediaPayload && (
                          resolvedMedia?.url ? (
                            <a
                              href={resolvedMedia.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-secondary btn-sm"
                            >
                              <span>Gateway /media/</span>
                              <ExternalLinkIcon size={11} />
                            </a>
                          ) : mediaEntry === "checking" ? (
                            <span className="file-role-tag">Checking /media/...</span>
                          ) : (
                            <span className="file-role-tag">/media/ unavailable</span>
                          )
                        )}
                        <a
                          href={buildGatewayViewUrl(file.manifestSig ?? file.sourceSig, file.chain, resolvedMedia?.gateway ?? activeGateway)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary btn-sm"
                        >
                          <span>Gateway /view/</span>
                          <ExternalLinkIcon size={11} />
                        </a>
                        <a
                          href={buildExplorerTxUrl(file.sourceSig, file.chain)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary btn-sm"
                        >
                          <span>{file.chain === "solana" ? "Solscan Tx" : "BscScan Tx"}</span>
                          <ExternalLinkIcon size={11} />
                        </a>
                        {resolvedTorrent?.url ? (
                          <a
                            href={resolvedTorrent.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary btn-sm"
                          >
                            Download .torrent
                          </a>
                        ) : hasTorrentManifest && torrentEntry === "checking" ? (
                          <span className="file-role-tag">Checking .torrent...</span>
                        ) : hasTorrentManifest ? (
                          <span className="file-role-tag">.torrent unavailable</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      <FileInspector
        file={inspectedFile}
        repoId={repo.repoId}
        activeGateway={activeGateway}
        onClose={() => onSelectFile(null)}
      />
    </div>
  );
}
