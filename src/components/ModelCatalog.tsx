import { TASK_METADATA } from "../data/verified-catalog.ts";
import { fileTorrentUrl, formatBytes, formatRelativeTime, gatewayHost } from "../lib/links.ts";
import type {
  CatalogFilterState,
  LiveSyncStatus,
  ModelRepo,
  SortOption,
} from "../types.ts";
import {
  BoltIcon,
  HeartIcon,
  OrgAvatar,
  SearchIcon,
  ShieldCheckIcon,
  SlidersIcon,
  TaskIcon,
} from "./Icons.tsx";

interface ModelCatalogProps {
  readonly repos: readonly ModelRepo[];
  readonly totalRepoCount: number;
  readonly filters: CatalogFilterState;
  readonly onUpdateFilters: (patch: Partial<CatalogFilterState>) => void;
  readonly onResetFilters: () => void;
  readonly onSelectRepo: (repo: ModelRepo) => void;
  readonly likedRepoIds: ReadonlySet<string>;
  readonly syncStatus: LiveSyncStatus;
  readonly onRefreshLive: () => void;
  readonly onOpenMobileFilters: () => void;
  readonly onOpenNewModelForChain: (chain: "solana" | "bsc") => void;
}

export function ModelCatalog({
  repos,
  totalRepoCount,
  filters,
  onUpdateFilters,
  onResetFilters,
  onSelectRepo,
  likedRepoIds,
  syncStatus,
  onRefreshLive,
  onOpenMobileFilters,
  onOpenNewModelForChain,
}: ModelCatalogProps) {
  return (
    <section className="catalog-main" aria-label="On-chain AI models">
      <div className="catalog-toolbar">
        <div className="catalog-toolbar-left">
          <h1 className="catalog-title">Models</h1>
          <span className="catalog-count" aria-live="polite">
            {repos.length.toLocaleString("en-US")}
            {repos.length !== totalRepoCount ? ` / ${totalRepoCount}` : ""}
          </span>

          <label className="catalog-name-filter" aria-label="Filter models by name">
            <SearchIcon size={13} />
            <input
              type="search"
              value={filters.query}
              onChange={(e) => onUpdateFilters({ query: e.target.value })}
              placeholder="Filter by name"
              className="catalog-name-input"
              spellCheck={false}
            />
          </label>
        </div>

        <div className="catalog-toolbar-right">
          <button
            type="button"
            className="mobile-filters-btn"
            onClick={onOpenMobileFilters}
          >
            <SlidersIcon size={14} />
            <span>Filters</span>
          </button>

          <button
            type="button"
            className={`inference-pill${filters.browserRunnableOnly ? " is-active" : ""}`}
            aria-pressed={filters.browserRunnableOnly}
            onClick={() => onUpdateFilters({ browserRunnableOnly: !filters.browserRunnableOnly })}
          >
            <span className="pill-bolt">
              <BoltIcon size={12} />
            </span>
            <span>Inference Available</span>
          </button>

          <label className="hf-switch-label">
            <input
              type="checkbox"
              className="hf-switch-input"
              checked={filters.torrentOnly}
              onChange={(e) => onUpdateFilters({ torrentOnly: e.target.checked })}
            />
            <span className="hf-switch-track" aria-hidden="true">
              <span className="hf-switch-thumb" />
            </span>
            <span>.torrent WebSeed</span>
          </label>

          <label className="sort-select-wrap" aria-label="Sort models">
            <span className="sort-prefix" aria-hidden="true">
              Sort:
            </span>
            <select
              className="sort-select"
              value={filters.sort}
              onChange={(e) => onUpdateFilters({ sort: e.target.value as SortOption })}
            >
              <option value="recent">Recently inscribed</option>
              <option value="liked">Liked</option>
              <option value="largest">Largest</option>
              <option value="smallest">Smallest</option>
              <option value="files">Most files</option>
            </select>
          </label>
        </div>
      </div>

      <div className="live-status-bar">
        <div className="live-status-left">
          <span
            className={`live-dot live-dot-${syncStatus.state}`}
            aria-hidden="true"
          />
          <span className="live-status-text">{syncStatus.message}</span>
        </div>
        <button
          type="button"
          className="live-refresh-btn"
          onClick={onRefreshLive}
          disabled={syncStatus.state === "syncing"}
        >
          {syncStatus.state === "syncing" ? "Syncing..." : "Sync live"}
        </button>
      </div>

      {repos.length === 0 ? (
        <div className="empty-catalog-card">
          <h2 className="empty-catalog-title">
            {filters.chain === "bsc"
              ? "No models indexed on BSC IQ yet"
              : "No matching on-chain models"}
          </h2>
          <p className="empty-catalog-desc">
            {filters.chain === "bsc"
              ? `IQ Face reads live BSC rows from iq6900-codein-feed-v1 / global-feed via ${gatewayHost(syncStatus.gatewayUrl)} (?network=bsc) with multi-gateway failover. Estimate BSC costs or prepare a v7 manifest.`
              : "Clear an active filter or search by filename, architecture, or task."}
          </p>
          <div className="empty-catalog-actions">
            {filters.chain === "bsc" && (
              <button
                type="button"
                className="btn-primary-amber"
                onClick={() => onOpenNewModelForChain("bsc")}
              >
                Prepare BSC Model
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onResetFilters}>
              Show all models
            </button>
          </div>
        </div>
      ) : (
        <div className="model-card-list">
          {repos.map((repo) => {
            const taskMeta = TASK_METADATA[repo.task];
            const isLiked = likedRepoIds.has(repo.repoId);
            const hasTorrent = repo.files.some((f) => fileTorrentUrl(f) !== null);
            const runtimeBadge = repo.format === "GGUF" ? "WASM" : "WebGPU";
            return (
              <article key={repo.id} className="model-card">
                <button
                  type="button"
                  className="model-card-hit"
                  onClick={() => onSelectRepo(repo)}
                >
                  <div className="model-card-row-top">
                    <div className="model-card-title-group">
                      <OrgAvatar org={repo.org} size={18} />
                      <span className="model-card-repo-id">{repo.repoId}</span>
                    </div>

                    <div className="model-card-right-badges">
                      <span className={`mini-chain-badge chain-${repo.chain}`}>
                        <span className={`chain-dot chain-dot-${repo.chain}`} aria-hidden="true" />
                        {repo.chain === "solana" ? "Solana IQ" : "BSC IQ"}
                      </span>
                      {repo.verified && (
                        <span className="mini-verified-badge" title="All files have recorded SHA-256 hashes">
                          <ShieldCheckIcon size={12} />
                          <span>SHA-256</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="model-card-row-meta">
                    <span className="meta-item meta-task" style={{ color: taskMeta.color }}>
                      <TaskIcon task={repo.task} />
                      <span>{repo.taskLabel}</span>
                    </span>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item mono-text">{repo.paramLabel}</span>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item mono-text">{formatBytes(repo.totalBytes)}</span>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item mono-text">
                      {repo.format} / {repo.quant}
                    </span>
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item">
                      {repo.files.length} {repo.files.length === 1 ? "file" : "files"}
                    </span>
                    {repo.updatedAt && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="meta-item">Updated {formatRelativeTime(repo.updatedAt)}</span>
                      </>
                    )}
                    {repo.browserRunnable && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="meta-item meta-runtime">
                          <BoltIcon size={11} />
                          <span>{runtimeBadge}</span>
                        </span>
                      </>
                    )}
                    {hasTorrent && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="meta-item mono-text">.torrent</span>
                      </>
                    )}
                    {isLiked && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="meta-item meta-liked">
                          <HeartIcon size={12} filled />
                          <span>Liked</span>
                        </span>
                      </>
                    )}
                  </div>
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
