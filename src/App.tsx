import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TASK_ORDER, VERIFIED_MODEL_REPOS } from "./data/verified-catalog.ts";
import { buildDatasetCatalog } from "./lib/datasets.ts";
import { DEFAULT_FILTERS, filterAndSortRepos } from "./lib/filters.ts";
import { fetchLiveOnChainCatalog } from "./lib/gateway.ts";
import { buildGroupedModelCatalog } from "./lib/grouping.ts";
import { DEFAULT_GATEWAY, GATEWAY_POOL, gatewayHost, INSCRIBE_CODES_URL, IQ_LABS_URL } from "./lib/links.ts";
import {
  buildRouteSearch,
  buildRouteTitle,
  HOME_ROUTE,
  parseRoute,
  routesEqual,
  type AppRoute,
} from "./lib/routing.ts";
import type {
  CatalogFilterState,
  ChainId,
  LiveSyncStatus,
  ModelRepo,
  OnChainDataset,
  RawBoardArchiveRow,
  RepoTab,
  TaskId,
  TopNavSection,
} from "./types.ts";
import { DatasetsView } from "./components/DatasetsView.tsx";
import { Header } from "./components/Header.tsx";
import { ModelCatalog } from "./components/ModelCatalog.tsx";
import { ModelRepoView } from "./components/ModelRepoView.tsx";
import { NewModelModal } from "./components/NewModelModal.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SpacesView } from "./components/SpacesView.tsx";
import { ToastProvider } from "./components/Toast.tsx";

const LIKES_STORAGE_KEY = "iq-hub-liked-repos-v1";
const THEME_STORAGE_KEY = "iq-hub-color-scheme";

function readInitialTheme(): "dark" | "light" {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return "dark";
}

function readInitialLikes(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === "string"));
    }
  } catch {
    // Ignore malformed localStorage state.
  }
  return new Set();
}

function readWindowRoute(): AppRoute {
  if (typeof window === "undefined") return HOME_ROUTE;
  return parseRoute(window.location.search, window.location.hash);
}

function AppInner() {
  const [theme, setTheme] = useState<"dark" | "light">(readInitialTheme);
  const [route, setRoute] = useState<AppRoute>(readWindowRoute);
  const [filters, setFilters] = useState<CatalogFilterState>(() => ({
    ...DEFAULT_FILTERS,
    query: readWindowRoute().search,
  }));
  const [liveRows, setLiveRows] = useState<readonly RawBoardArchiveRow[]>([]);
  const [likedRepos, setLikedRepos] = useState<Set<string>>(readInitialLikes);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalChain, setModalChain] = useState<ChainId>("solana");
  const [modalRepoName, setModalRepoName] = useState<string | undefined>(undefined);
  const [syncStatus, setSyncStatus] = useState<LiveSyncStatus>({
    state: "syncing",
    gatewayUrl: DEFAULT_GATEWAY,
    solanaRowCount: 0,
    bscRowCount: 0,
    lastSyncedAt: null,
    message: `Syncing live IQ index via ${gatewayHost(DEFAULT_GATEWAY)} (${GATEWAY_POOL.length} gateways)...`,
  });

  const routeRef = useRef(route);
  routeRef.current = route;

  const commitRoute = useCallback((next: AppRoute, mode: "push" | "replace" = "push") => {
    setRoute(next);
    if (typeof window === "undefined") return;
    const nextSearch = buildRouteSearch(next);
    const nextUrl = `${window.location.pathname}${nextSearch}`;
    if (!routesEqual(routeRef.current, next) || window.location.search !== nextSearch || window.location.hash) {
      if (mode === "replace") window.history.replaceState(null, "", nextUrl);
      else window.history.pushState(null, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.search, window.location.hash);
      setRoute(parsed);
      setFilters((prev) => (prev.query === parsed.search ? prev : { ...prev, query: parsed.search }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.title = buildRouteTitle(route);
  }, [route]);

  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = theme;
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Non-fatal if storage is blocked.
    }
  }, [theme]);

  const syncLiveCatalog = useCallback(async (signal?: AbortSignal) => {
    setSyncStatus((prev) => ({
      ...prev,
      state: "syncing",
      message: `Syncing live IQ index via ${gatewayHost(DEFAULT_GATEWAY)} (${GATEWAY_POOL.length} gateways)...`,
    }));
    try {
      const result = await fetchLiveOnChainCatalog({ signal });
      if (signal?.aborted) return;
      if (result.ok) {
        const combined = [...result.solanaRows, ...result.bscRows];
        setLiveRows(combined);
        const host = gatewayHost(result.gatewayUsed);
        setSyncStatus({
          state: "live",
          gatewayUrl: result.gatewayUsed,
          solanaRowCount: result.solanaRows.length,
          bscRowCount: result.bscRows.length,
          lastSyncedAt: Date.now(),
          message: `Live on-chain index: ${host}${result.failedOver ? " (failover)" : ""} (${result.solanaRows.length} Solana rows · ${result.bscRows.length} BSC rows)`,
        });
      } else {
        setSyncStatus({
          state: "fallback",
          gatewayUrl: DEFAULT_GATEWAY,
          solanaRowCount: 0,
          bscRowCount: 0,
          lastSyncedAt: Date.now(),
          message: `Verified Solana IQ snapshot ready (${VERIFIED_MODEL_REPOS.length} repos · gateways offline)`,
        });
      }
    } catch {
      if (signal?.aborted) return;
      setSyncStatus({
        state: "fallback",
        gatewayUrl: DEFAULT_GATEWAY,
        solanaRowCount: 0,
        bscRowCount: 0,
        lastSyncedAt: Date.now(),
        message: `Verified Solana IQ snapshot ready (${VERIFIED_MODEL_REPOS.length} repos)`,
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void syncLiveCatalog(controller.signal);
    return () => controller.abort();
  }, [syncLiveCatalog]);

  const allRepos = useMemo(() => buildGroupedModelCatalog(liveRows), [liveRows]);
  const allDatasets = useMemo(() => buildDatasetCatalog(liveRows), [liveRows]);

  const visibleRepos = useMemo(
    () => filterAndSortRepos(allRepos, filters, likedRepos),
    [allRepos, filters, likedRepos],
  );

  const selectedRepo = useMemo(
    () =>
      route.view === "models" && route.repoId
        ? allRepos.find((r) => r.repoId === route.repoId) ?? null
        : null,
    [allRepos, route.view, route.repoId],
  );

  const selectedDataset = useMemo(
    () =>
      route.view === "datasets" && route.repoId
        ? allDatasets.find((d) => d.repoId === route.repoId) ?? null
        : null,
    [allDatasets, route.view, route.repoId],
  );

  const taskCounts = useMemo(() => {
    const counts = Object.fromEntries(TASK_ORDER.map((t) => [t, 0])) as Record<TaskId, number>;
    for (const repo of allRepos) {
      if (filters.chain !== "all" && repo.chain !== filters.chain) continue;
      counts[repo.task] = (counts[repo.task] ?? 0) + 1;
    }
    return counts;
  }, [allRepos, filters.chain]);

  const licenses = useMemo(
    () => Array.from(new Set(allRepos.map((r) => r.license))).sort(),
    [allRepos],
  );

  const updateFilters = useCallback(
    (patch: Partial<CatalogFilterState>) => {
      setFilters((prev) => ({ ...prev, ...patch }));
      if (patch.query !== undefined) {
        const nextSearch = patch.query;
        if (routeRef.current.repoId) {
          commitRoute({ ...HOME_ROUTE, view: routeRef.current.view, search: nextSearch }, "push");
        } else {
          commitRoute({ ...routeRef.current, search: nextSearch }, "replace");
        }
      }
    },
    [commitRoute],
  );

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    if (!routeRef.current.repoId && routeRef.current.search) {
      commitRoute({ ...routeRef.current, search: "" }, "replace");
    }
  }, [commitRoute]);

  const toggleLike = useCallback((repoId: string) => {
    setLikedRepos((prev) => {
      const next = new Set(prev);
      if (next.has(repoId)) next.delete(repoId);
      else next.add(repoId);
      try {
        localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // Ignore storage write failure.
      }
      return next;
    });
  }, []);

  const handleSelectNav = (section: TopNavSection) => {
    setMobileFiltersOpen(false);
    commitRoute({ ...HOME_ROUTE, view: section, search: filters.query }, "push");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const handleSelectRepo = (repo: ModelRepo) => {
    commitRoute({ view: "models", repoId: repo.repoId, tab: "card", file: null, search: "" }, "push");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const handleRepoTabChange = (tab: RepoTab) => {
    commitRoute(
      { ...routeRef.current, tab, file: tab === "files" ? routeRef.current.file : null },
      "push",
    );
  };

  const handleSelectFile = (filename: string | null) => {
    commitRoute(
      { ...routeRef.current, tab: filename ? "files" : routeRef.current.tab, file: filename },
      "push",
    );
  };

  const handleSelectDataset = (dataset: OnChainDataset) => {
    commitRoute({ view: "datasets", repoId: dataset.repoId, tab: "files", file: null, search: "" }, "push");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openNewModelModal = (chain: ChainId = "solana", repoName?: string) => {
    setModalChain(chain);
    setModalRepoName(repoName);
    setModalOpen(true);
  };

  const missingRepoId =
    route.repoId &&
    ((route.view === "models" && !selectedRepo) || (route.view === "datasets" && !selectedDataset))
      ? route.repoId
      : null;

  return (
    <div className="app-shell">
      <Header
        activeNav={route.view}
        onSelectNav={handleSelectNav}
        searchQuery={filters.query}
        onSearchChange={(value) => updateFilters({ query: value })}
        chainFilter={filters.chain}
        onChainChange={(chain) => {
          updateFilters({ chain });
          if (route.repoId) {
            commitRoute({ ...HOME_ROUTE, view: route.view, search: filters.query }, "push");
          }
        }}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
        onOpenNewModel={() =>
          openNewModelModal(filters.chain === "bsc" ? "bsc" : "solana", undefined)
        }
        onGoHome={() => {
          setFilters(DEFAULT_FILTERS);
          setMobileFiltersOpen(false);
          commitRoute(HOME_ROUTE, "push");
        }}
      />

      <main className="app-main">
        {missingRepoId ? (
          <section className="section-container">
            <div className="empty-catalog-card">
              <h1 className="empty-catalog-title">Repository not found</h1>
              <p className="empty-catalog-desc">
                <code className="inline-mono">{missingRepoId}</code> is not in the currently indexed{" "}
                {route.view === "datasets" ? "datasets" : "models"}.
                {syncStatus.state === "syncing" ? " Still syncing live board rows..." : ""}
              </p>
              <div className="empty-catalog-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => commitRoute({ ...HOME_ROUTE, view: route.view }, "push")}
                >
                  Back to {route.view === "datasets" ? "Datasets" : "Models"}
                </button>
              </div>
            </div>
          </section>
        ) : route.view === "models" && selectedRepo ? (
          <ModelRepoView
            repo={selectedRepo}
            activeTab={route.tab}
            selectedFileName={route.file}
            activeGateway={syncStatus.gatewayUrl}
            isLiked={likedRepos.has(selectedRepo.repoId)}
            onTabChange={handleRepoTabChange}
            onSelectFile={handleSelectFile}
            onToggleLike={toggleLike}
            onBack={() => commitRoute({ ...HOME_ROUTE, view: "models", search: filters.query }, "push")}
            onOpenUploadForRepo={(repo) => openNewModelModal(repo.chain, repo.repoId)}
          />
        ) : route.view === "models" ? (
          <div className="catalog-layout">
            <Sidebar
              filters={filters}
              onUpdateFilters={updateFilters}
              onResetFilters={resetFilters}
              taskCounts={taskCounts}
              licenses={licenses}
              mobileOpen={mobileFiltersOpen}
              onCloseMobile={() => setMobileFiltersOpen(false)}
            />
            <ModelCatalog
              repos={visibleRepos}
              totalRepoCount={allRepos.length}
              filters={filters}
              onUpdateFilters={updateFilters}
              onResetFilters={resetFilters}
              onSelectRepo={handleSelectRepo}
              likedRepoIds={likedRepos}
              syncStatus={syncStatus}
              onRefreshLive={() => void syncLiveCatalog()}
              onOpenMobileFilters={() => setMobileFiltersOpen(true)}
              onOpenNewModelForChain={(chain) => openNewModelModal(chain)}
            />
          </div>
        ) : route.view === "datasets" ? (
          <DatasetsView
            datasets={allDatasets}
            selectedDataset={selectedDataset}
            selectedFileName={route.file}
            activeGateway={syncStatus.gatewayUrl}
            query={filters.query}
            chainFilter={filters.chain}
            onSelectDataset={handleSelectDataset}
            onSelectFile={handleSelectFile}
            onBack={() => commitRoute({ ...HOME_ROUTE, view: "datasets", search: filters.query }, "push")}
            onResetFilters={resetFilters}
            onOpenUpload={(chain, repoName) => openNewModelModal(chain, repoName)}
          />
        ) : (
          <SpacesView query={filters.query} onResetSearch={resetFilters} />
        )}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span className="footer-brand">
            <strong>IQ Face</strong> · Powered by IQ
          </span>
          <div className="footer-links">
            <a href={`${IQ_LABS_URL}/`} target="_blank" rel="noopener noreferrer">
              iqlabs.dev
            </a>
            <span className="meta-dot" aria-hidden="true">·</span>
            <a href={`${INSCRIBE_CODES_URL}/`} target="_blank" rel="noopener noreferrer">
              inscribe.codes
            </a>
            <span className="meta-dot" aria-hidden="true">·</span>
            <a href={`${syncStatus.gatewayUrl}/health`} target="_blank" rel="noopener noreferrer">
              gateway health
            </a>
          </div>
        </div>
      </footer>

      <NewModelModal
        open={modalOpen}
        initialChain={modalChain}
        initialRepoName={modalRepoName}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppInner />
    </ToastProvider>
  );
}

export default App;
