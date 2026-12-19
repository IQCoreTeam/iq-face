import { TASK_METADATA } from "../data/verified-catalog.ts";
import { formatBytes, formatRelativeTime } from "../lib/links.ts";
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

          <label className="hf-switch-label">
            <input
              type="checkbox"
              className="hf-switch-input"
              checked={filters.browserRunnableOnly}
              onChange={(e) => onUpdateFilters({ browserRunnableOnly: e.target.checked })}
            />
            <span className="hf-switch-track" aria-hidden="true">
              <span className="hf-switch-thumb" />
            </span>
            <span>Browser runnable</span>
          </label>

          <button
            type="button"
            className={`weights-ready-pill${filters.weightsReadyOnly ? " is-active" : ""}`}
            aria-pressed={filters.weightsReadyOnly}
            onClick={() => onUpdateFilters({ weightsReadyOnly: !filters.weightsReadyOnly })}
          >
            <span className="pill-bolt">
              <BoltIcon size={12} />
            </span>
            <span>weights.sol Ready</span>
          </button>

          <label className="sort-select-wrap" aria-label="Sort models">
            <span className="sort-prefix" aria-hidden="true">
              Sort:
            </span>
            <select
              className="sort-select"
              value={filters.sort}
              onChange={(e) => onUpdateFilters({ sort: e.target.value as SortOption })}
            >
              <option value="trending">Trending</option>
              <option value="recent">Recently inscribed</option>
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
              ? "No AI models inscribed on BSC IQ yet"
              : "No matching on-chain models"}
          </h2>
          <p className="empty-catalog-desc">
            {filters.chain === "bsc"
              ? "IQ Hub reads live BSC records from iq6900-codein-feed-v1 / global-feed via gateway.solanainternet.com (?network=bsc). Preview inscription costs or publish the first BSC model."
              : "Try clearing one of your active filters or searching by filename, architecture, or task."}
          </p>
          <div className="empty-catalog-actions">
            {filters.chain === "bsc" && (
              <button
                type="button"
                className="btn-primary-amber"
                onClick={() => onOpenNewModelForChain("bsc")}
              >
                Preview BSC Model Inscription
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
            const displayLikes = repo.likes + (isLiked ? 1 : 0);
            return (
              <article key={repo.id} className="model-card">
                <button
                  type="button"
                  className="model-card-hit"
                  onClick={() => onSelectRepo(repo)}
                >
                  <div className="model-card-row-top">
                    <div className="model-card-title-group">
                      <OrgAvatar org={repo.org} size={16} />
                      <span className="model-card-repo-id">{repo.repoId}</span>
                    </div>

                    <div className="model-card-right-badges">
                      <span className={`mini-chain-badge chain-${repo.chain}`}>
                        <span className={`chain-dot chain-dot-${repo.chain}`} aria-hidden="true" />
                        {repo.chain === "solana" ? "Solana IQ" : "BSC IQ"}
                      </span>
                      {repo.verified && (
                        <span className="mini-verified-badge" title="All files SHA-256 verified">
                          <ShieldCheckIcon size={12} />
                          <span>SHA-256 Verified</span>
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
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item">Updated {formatRelativeTime(repo.updatedAt)}</span>
                    {repo.browserRunnable && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="meta-item meta-weights">
                          <BoltIcon size={12} />
                          <span>weights.sol</span>
                        </span>
                      </>
                    )}
                    <span className="meta-dot" aria-hidden="true">·</span>
                    <span className="meta-item">
                      <HeartIcon size={12} filled={isLiked} />
                      <span>{displayLikes}</span>
                    </span>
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
