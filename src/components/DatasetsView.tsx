import { VERIFIED_DATASETS } from "../data/verified-catalog.ts";
import {
  buildExplorerTxUrl,
  buildGatewayMediaUrl,
  buildTorrentWebSeedUrl,
  formatBytes,
} from "../lib/links.ts";
import type { ChainFilter } from "../types.ts";
import {
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  OrgAvatar,
  ShieldCheckIcon,
} from "./Icons.tsx";

interface DatasetsViewProps {
  readonly query: string;
  readonly chainFilter: ChainFilter;
}

export function DatasetsView({ query, chainFilter }: DatasetsViewProps) {
  const q = query.trim().toLowerCase();
  const datasets = VERIFIED_DATASETS.filter((ds) => {
    if (chainFilter !== "all" && ds.chain !== chainFilter) return false;
    if (!q) return true;
    return `${ds.repoId} ${ds.category} ${ds.summary}`.toLowerCase().includes(q);
  });

  return (
    <section className="section-container" aria-label="On-chain datasets">
      <div className="section-header-row">
        <div>
          <h1 className="section-title">
            <DatabaseIcon size={20} />
            <span>Datasets</span>
            <span className="catalog-count">{datasets.length}</span>
          </h1>
          <p className="section-subtitle">
            Permanently inscribed speaker voice embeddings, tokenizers, and open archives anchored
            on IQ.
          </p>
        </div>
      </div>

      {datasets.length === 0 ? (
        <div className="empty-catalog-card">
          <h2 className="empty-catalog-title">No matching on-chain datasets</h2>
          <p className="empty-catalog-desc">
            Switch the chain filter to All or Solana to browse inscribed datasets and tokenizer
            packs.
          </p>
        </div>
      ) : (
        <div className="datasets-grid">
          {datasets.map((ds) => (
            <article key={ds.id} className="dataset-card">
              <div className="dataset-card-top">
                <div className="model-card-title-group">
                  <OrgAvatar org={ds.org} size={18} />
                  <h2 className="dataset-card-id mono-text">{ds.repoId}</h2>
                </div>
                <span className="mini-chain-badge chain-solana">
                  <span className="chain-dot chain-dot-solana" aria-hidden="true" />
                  <span>Solana IQ</span>
                </span>
              </div>

              <p className="dataset-card-summary">{ds.summary}</p>

              <div className="dataset-card-meta">
                <span>{ds.category}</span>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span className="mono-text">{formatBytes(ds.totalBytes)}</span>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span>{ds.fileCount} files</span>
                <span className="meta-dot" aria-hidden="true">·</span>
                <span className="meta-verified-inline">
                  <ShieldCheckIcon size={12} />
                  <span>SHA-256</span>
                </span>
              </div>

              <div className="dataset-card-actions">
                <a
                  href={buildGatewayMediaUrl(ds.sourceSig, ds.chain)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary btn-sm"
                >
                  <DownloadIcon size={13} />
                  <span>Gateway</span>
                </a>
                {ds.manifestSig && (
                  <a
                    href={buildTorrentWebSeedUrl(ds.manifestSig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary btn-sm"
                  >
                    <span>.torrent</span>
                  </a>
                )}
                <a
                  href={buildExplorerTxUrl(ds.sourceSig, ds.chain)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary btn-sm"
                >
                  <span>Solscan</span>
                  <ExternalLinkIcon size={12} />
                </a>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
