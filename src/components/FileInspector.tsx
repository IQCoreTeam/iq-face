import { useEffect, useRef, useState } from "react";
import { downloadOnChainFile } from "../lib/download.ts";
import {
  resolveMediaUrl,
  resolveTorrentUrl,
  type MediaResolution,
  type TorrentResolution,
} from "../lib/gateway.ts";
import {
  buildBscAddressUrl,
  buildExplorerTxUrl,
  buildGatewayViewUrl,
  buildSolscanAccountUrl,
  buildWebSeedMagnetUri,
  DEFAULT_GATEWAY,
  fileTorrentUrl,
  formatBytes,
  formatExactBytes,
  formatRelativeTime,
  formatUtcDate,
  gatewayHost,
} from "../lib/links.ts";
import { chooseVerifyMode, verifyOnChainFile, type VerifyResult } from "../lib/verify.ts";
import type { ModelFileEntry } from "../types.ts";
import { CheckIcon, CloseIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, FileIcon, ShieldCheckIcon } from "./Icons.tsx";
import { useCopyState, useToast } from "./Toast.tsx";

interface FileInspectorProps {
  readonly file: ModelFileEntry | null;
  readonly repoId: string;
  readonly activeGateway?: string;
  readonly onClose: () => void;
}

type VerifyState =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly loaded: number; readonly total: number }
  | { readonly status: "done"; readonly result: VerifyResult }
  | { readonly status: "error"; readonly message: string };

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

function errorMessage(error: unknown) {
  if (error instanceof DOMException && error.name === "AbortError") return "Cancelled.";
  return error instanceof Error ? error.message : "Request failed.";
}

export function FileInspector({ file, repoId, activeGateway = DEFAULT_GATEWAY, onClose }: FileInspectorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { notify } = useToast();
  const { copiedKey, copy } = useCopyState();
  const [verify, setVerify] = useState<VerifyState>({ status: "idle" });
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [mediaState, setMediaState] = useState<"checking" | MediaResolution>("checking");
  const [torrentState, setTorrentState] = useState<"checking" | TorrentResolution>("checking");
  const [probeNonce, setProbeNonce] = useState(0);
  const [lastFile, setLastFile] = useState<ModelFileEntry | null>(file);

  if (file && file !== lastFile) setLastFile(file);
  const shown = file ?? lastFile;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (file && !dialog.open) dialog.showModal();
    if (!file && dialog.open) dialog.close();
  }, [file]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setVerify({ status: "idle" });
    setDownload(null);
    setDownloadError(null);
  }, [file?.id]);

  useEffect(() => {
    if (!file || file.noMediaPayload) {
      setMediaState(UNAVAILABLE_MEDIA);
      return;
    }
    const controller = new AbortController();
    setMediaState("checking");
    void resolveMediaUrl(file, { gateway: activeGateway, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setMediaState(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMediaState(UNAVAILABLE_MEDIA);
      });
    return () => controller.abort();
  }, [file, activeGateway, probeNonce]);

  useEffect(() => {
    if (!file || !fileTorrentUrl(file)) {
      setTorrentState(UNAVAILABLE_TORRENT);
      return;
    }
    const controller = new AbortController();
    setTorrentState("checking");
    void resolveTorrentUrl(file, { gateway: activeGateway, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setTorrentState(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setTorrentState(UNAVAILABLE_TORRENT);
      });
    return () => controller.abort();
  }, [file, activeGateway, probeNonce]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleClose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    onClose();
  };

  if (!shown) {
    return <dialog ref={dialogRef} className="file-inspector" aria-label="File details" onClose={handleClose} />;
  }

  const canStream = !shown.noMediaPayload;
  const resolvedMedia = mediaState !== "checking" && mediaState.available ? mediaState : null;
  const mediaUrl = resolvedMedia?.url ?? null;
  const hasTorrentManifest = fileTorrentUrl(shown) !== null;
  const resolvedTorrent = torrentState !== "checking" && torrentState.available ? torrentState : null;
  const torrentUrl = resolvedTorrent?.url ?? null;
  const magnet = resolvedMedia?.gateway
    ? buildWebSeedMagnetUri(shown, resolvedMedia.gateway, resolvedTorrent?.gateway ?? null)
    : null;
  const mode = chooseVerifyMode(shown.bytes);
  const explorerName = shown.chain === "solana" ? "Solscan" : "BscScan";

  const runVerify = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setVerify({ status: "running", loaded: 0, total: shown.bytes });
    try {
      const result = await verifyOnChainFile(shown, {
        gateway: activeGateway,
        signal: controller.signal,
        onProgress: (loaded, total) => {
          if (!controller.signal.aborted) {
            setVerify({ status: "running", loaded, total });
          }
        },
      });
      if (controller.signal.aborted) return;
      setVerify({ status: "done", result });
      notify(result.ok ? `${shown.filename}: verified` : `${shown.filename}: verification failed`, result.ok ? "success" : "error");
    } catch (error) {
      if (controller.signal.aborted) return;
      setVerify({ status: "error", message: errorMessage(error) });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const runDownload = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloadError(null);
    setDownload({ loaded: 0, total: shown.bytes });
    try {
      const outcome = await downloadOnChainFile(shown, {
        gateway: resolvedMedia?.gateway ?? activeGateway,
        signal: controller.signal,
        onProgress: (loaded, total) => {
          if (!controller.signal.aborted) {
            setDownload({ loaded, total });
          }
        },
      });
      if (controller.signal.aborted) return;
      if (outcome.kind === "saved") {
        notify(`Saved ${shown.filename} (SHA-256 verified)`, "success");
      } else {
        notify(`Opened the gateway stream. The browser saves it under the signature name; rename it to ${shown.filename}.`, "info");
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = errorMessage(error);
        setDownloadError(message);
        notify(`Download failed: ${message}`, "error");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setDownload(null);
    }
  };

  const busy = verify.status === "running" || download !== null;
  const progress = verify.status === "running" ? verify : download;
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : 0;

  return (
    <dialog
      ref={dialogRef}
      className="file-inspector"
      aria-labelledby="file-inspector-title"
      onClose={handleClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current?.close();
      }}
    >
      <div className="inspector-shell">
        <header className="inspector-head">
          <div className="inspector-crumb mono-text">
            <span>{repoId}</span>
            <span className="inspector-crumb-sep">/</span>
            <span>main</span>
          </div>
          <button type="button" className="dialog-close-btn" aria-label="Close file details" onClick={() => dialogRef.current?.close()}>
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="inspector-title-row">
          <FileIcon size={16} />
          <h2 id="file-inspector-title" className="inspector-title mono-text">{shown.filename}</h2>
          <button
            type="button"
            className="icon-copy-btn"
            aria-label="Copy filename"
            onClick={() => void copy("name", shown.filename, "filename")}
          >
            {copiedKey === "name" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          </button>
        </div>
        <div className="inspector-tags">
          <span className="file-role-tag">{shown.role}</span>
          <span className="file-role-tag mono-text">{shown.mime}</span>
          <span className={`mini-chain-badge chain-${shown.chain}`}>
            <span className={`chain-dot chain-dot-${shown.chain}`} aria-hidden="true" />
            {shown.chain === "solana" ? "Solana" : "BSC"}
          </span>
          {shown.fromLiveBoard && <span className="file-role-tag">live board</span>}
        </div>

        <div className="inspector-actions">
          {canStream && (
            <button type="button" className="btn-primary-amber btn-sm" onClick={() => void runDownload()} disabled={busy}>
              <DownloadIcon size={13} />
              <span>
                {download
                  ? `Downloading ${pct}%`
                  : downloadError
                    ? `Retry download (${formatBytes(shown.bytes)})`
                    : `Download (${formatBytes(shown.bytes)})`}
              </span>
            </button>
          )}
          {canStream && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => void runVerify()} disabled={busy}>
              <ShieldCheckIcon size={13} />
              <span>
                {verify.status === "running"
                  ? mode === "full" ? `Hashing ${pct}%` : "Checking..."
                  : mode === "full" ? "Verify SHA-256 live" : "Verify size + gateway digest"}
              </span>
            </button>
          )}
          {torrentUrl && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => void copy("torrent", torrentUrl, ".torrent link")}>
              {copiedKey === "torrent" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
              <span>{copiedKey === "torrent" ? "Copied" : "Copy .torrent"}</span>
            </button>
          )}
          {busy && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                abortRef.current?.abort();
                abortRef.current = null;
                if (download !== null) setDownload(null);
                if (verify.status === "running") {
                  setVerify({ status: "error", message: "Cancelled." });
                }
              }}
            >
              Cancel
            </button>
          )}
        </div>

        {progress && (
          <div className="inspector-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}

        {downloadError && (
          <div className="verify-panel is-bad" role="alert">
            <strong>Download unavailable</strong>
            <p>{downloadError}</p>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void runDownload()} disabled={busy}>
              Retry download
            </button>
          </div>
        )}

        {!canStream && (
          <div className="inspector-note">
            This manifest has no separate payload session, so the gateway has no /media/ stream for it. Inspect the
            record on the gateway viewer instead.
          </div>
        )}

        {verify.status === "done" && (
          <div className={`verify-panel ${verify.result.ok ? "is-ok" : "is-bad"}`}>
            <strong>
              {verify.result.ok
                ? verify.result.mode === "full" ? "SHA-256 match" : "Size and gateway digest match"
                : "Mismatch"}
            </strong>
            <p>{verify.result.detail}</p>
            <dl className="verify-dl">
              {verify.result.computedSha256 && (
                <>
                  <dt>Computed here</dt>
                  <dd className="mono-text break-all">{verify.result.computedSha256}</dd>
                </>
              )}
              {verify.result.gatewayDigest && (
                <>
                  <dt>Gateway digest</dt>
                  <dd className="mono-text break-all">{verify.result.gatewayDigest}</dd>
                </>
              )}
              <dt>Gateway</dt>
              <dd className="mono-text">
                {gatewayHost(verify.result.gateway)}
                {verify.result.failedOver ? " (failover)" : ""}
              </dd>
              <dt>Bytes</dt>
              <dd className="mono-text">
                {verify.result.receivedBytes === null ? "not reported" : formatExactBytes(verify.result.receivedBytes)}
              </dd>
              <dt>Took</dt>
              <dd className="mono-text">{(verify.result.elapsedMs / 1000).toFixed(2)} s</dd>
            </dl>
          </div>
        )}
        {verify.status === "error" && <div className="verify-panel is-bad"><p>{verify.message}</p></div>}
        {verify.status === "idle" && canStream && mode === "head" && (
          <p className="inspector-hint">
            {formatBytes(shown.bytes)} is above the in-tab hashing limit, so the check compares the byte length and the
            SHA-256 the gateway attests. Download the file and run <code className="inline-mono">shasum -a 256</code> for
            a local hash.
          </p>
        )}

        <dl className="inspector-dl">
          <div className="inspector-row">
            <dt>Size</dt>
            <dd className="mono-text">
              {formatExactBytes(shown.bytes)} <span className="inspector-muted">({formatBytes(shown.bytes)})</span>
            </dd>
          </div>
          <div className="inspector-row">
            <dt>SHA-256</dt>
            <dd className="inspector-copy-row">
              <code className="mono-text break-all">{shown.sha256 || "not recorded"}</code>
              {shown.sha256 && (
                <button type="button" className="icon-copy-btn" aria-label="Copy SHA-256" onClick={() => void copy("sha", shown.sha256, "SHA-256")}>
                  {copiedKey === "sha" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                </button>
              )}
            </dd>
          </div>
          <div className="inspector-row">
            <dt>Payload tx</dt>
            <dd className="inspector-copy-row">
              <a href={buildExplorerTxUrl(shown.sourceSig, shown.chain)} target="_blank" rel="noopener noreferrer" className="proof-link mono-text break-all">
                {shown.sourceSig}
              </a>
              <button type="button" className="icon-copy-btn" aria-label="Copy payload signature" onClick={() => void copy("src", shown.sourceSig, "payload signature")}>
                {copiedKey === "src" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
              </button>
            </dd>
          </div>
          {shown.manifestSig && (
            <div className="inspector-row">
              <dt>Manifest tx</dt>
              <dd className="inspector-copy-row">
                <a href={buildExplorerTxUrl(shown.manifestSig, shown.chain)} target="_blank" rel="noopener noreferrer" className="proof-link mono-text break-all">
                  {shown.manifestSig}
                </a>
                <button type="button" className="icon-copy-btn" aria-label="Copy manifest signature" onClick={() => void copy("man", shown.manifestSig!, "manifest signature")}>
                  {copiedKey === "man" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                </button>
              </dd>
            </div>
          )}
          {shown.signer && (
            <div className="inspector-row">
              <dt>Signer</dt>
              <dd>
                <a
                  href={shown.chain === "solana" ? buildSolscanAccountUrl(shown.signer) : buildBscAddressUrl(shown.signer)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="proof-link mono-text break-all"
                >
                  {shown.signer}
                </a>
              </dd>
            </div>
          )}
          <div className="inspector-row">
            <dt>Block time</dt>
            <dd className="mono-text">
              {formatUtcDate(shown.blockTime)}
              {shown.blockTime ? <span className="inspector-muted"> ({formatRelativeTime(shown.blockTime)})</span> : null}
            </dd>
          </div>
          {canStream && (
            <div className="inspector-row">
              <dt>Gateway URL</dt>
              <dd className="inspector-copy-row">
                {mediaUrl ? (
                  <>
                    <a href={mediaUrl} target="_blank" rel="noopener noreferrer" className="proof-link mono-text break-all">{mediaUrl}</a>
                    <button type="button" className="icon-copy-btn" aria-label="Copy gateway URL" onClick={() => void copy("url", mediaUrl, "gateway URL")}>
                      {copiedKey === "url" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                    </button>
                  </>
                ) : mediaState === "checking" ? (
                  <span className="inspector-muted">Checking configured gateways...</span>
                ) : (
                  <>
                    <span className="inspector-muted">Unavailable on configured gateways</span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => setProbeNonce((n) => n + 1)}
                    >
                      Retry
                    </button>
                  </>
                )}
              </dd>
            </div>
          )}
          {shown.infoHash && (
            <div className="inspector-row">
              <dt>BT infohash</dt>
              <dd className="mono-text break-all">{shown.infoHash}</dd>
            </div>
          )}
          {hasTorrentManifest && (
            <div className="inspector-row">
              <dt>.torrent</dt>
              <dd>
                {torrentUrl ? (
                  <a href={torrentUrl} target="_blank" rel="noopener noreferrer" className="proof-link mono-text break-all">{torrentUrl}</a>
                ) : torrentState === "checking" ? (
                  <span className="inspector-muted">Checking configured gateways...</span>
                ) : (
                  <span className="inspector-muted">Unavailable on configured gateways (use direct /media/ download)</span>
                )}
              </dd>
            </div>
          )}
          {magnet && (
            <div className="inspector-row">
              <dt>Magnet</dt>
              <dd className="inspector-copy-row">
                <code className="mono-text break-all inspector-magnet">{magnet}</code>
                <button type="button" className="icon-copy-btn" aria-label="Copy magnet link" onClick={() => void copy("mag", magnet, "magnet link")}>
                  {copiedKey === "mag" ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                </button>
              </dd>
            </div>
          )}
        </dl>

        <div className="inspector-links">
          <a href={buildExplorerTxUrl(shown.sourceSig, shown.chain)} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm">
            <span>{explorerName}</span>
            <ExternalLinkIcon size={12} />
          </a>
          <a
            href={buildGatewayViewUrl(shown.manifestSig ?? shown.sourceSig, shown.chain, resolvedMedia?.gateway ?? activeGateway)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary btn-sm"
          >
            <span>Gateway /view/</span>
            <ExternalLinkIcon size={12} />
          </a>
        </div>
      </div>
    </dialog>
  );
}
