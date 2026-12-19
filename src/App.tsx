import { useCallback, useEffect, useMemo, useState } from "react";
import { TASK_ORDER, VERIFIED_MODEL_REPOS } from "./data/verified-catalog.ts";
import { DEFAULT_FILTERS, filterAndSortRepos } from "./lib/filters.ts";
import { fetchLiveOnChainCatalog } from "./lib/gateway.ts";
import { buildGroupedModelCatalog } from "./lib/grouping.ts";
import { DEFAULT_GATEWAY } from "./lib/links.ts";
import type {
  CatalogFilterState,
  ChainId,
  LiveSyncStatus,
  ModelRepo,
  RawBoardArchiveRow,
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

export function App() {
  const [theme, setTheme] = useState<"dark" | "light">(readInitialTheme);
  const [activeNav, setActiveNav] = useState<TopNavSection>("models");
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [filters, setFilters] = useState<CatalogFilterState>(DEFAULT_FILTERS);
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
    message: "Syncing live IQ index from gateway.solanainternet.com...",
  });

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
      message: "Syncing live IQ index from gateway.solanainternet.com...",
    }));
    try {
      const result = await fetchLiveOnChainCatalog({ signal });
      if (signal?.aborted) return;
      if (result.ok) {
        const combined = [...result.solanaRows, ...result.bscRows];
        setLiveRows(combined);
        const host = new URL(result.gatewayUsed).hostname;
        setSyncStatus({
          state: "live",
          gatewayUrl: result.gatewayUsed,
          solanaRowCount: result.solanaRows.length,
          bscRowCount: result.bscRows.length,
          lastSyncedAt: Date.now(),
          message: `Live on-chain index: ${host} (${result.solanaRows.length} Solana rows · ${result.bscRows.length} BSC rows)`,
        });
      } else {
        setSyncStatus({
          state: "fallback",
          gatewayUrl: DEFAULT_GATEWAY,
          solanaRowCount: 0,
          bscRowCount: 0,
          lastSyncedAt: Date.now(),
          message: `Verified Solana IQ snapshot ready (${VERIFIED_MODEL_REPOS.length} grouped repos · gateway offline)`,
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
        message: `Verified Solana IQ snapshot ready (${VERIFIED_MODEL_REPOS.length} grouped repos)`,
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void syncLiveCatalog(controller.signal);
    return () => controller.abort();
  }, [syncLiveCatalog]);

  const allRepos = useMemo(() => buildGroupedModelCatalog(liveRows), [liveRows]);

  const visibleRepos = useMemo(() => filterAndSortRepos(allRepos, filters), [allRepos, filters]);

  const selectedRepo = useMemo(
    () => (selectedRepoId ? allRepos.find((r) => r.repoId === selectedRepoId) ?? null : null),
    [allRepos, selectedRepoId],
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

  const updateFilters = useCallback((patch: Partial<CatalogFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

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
    setActiveNav(section);
    setSelectedRepoId(null);
    setMobileFiltersOpen(false);
  };

  const handleSelectRepo = (repo: ModelRepo) => {
    setSelectedRepoId(repo.repoId);
    setActiveNav("models");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openNewModelModal = (chain: ChainId = "solana", repoName?: string) => {
    setModalChain(chain);
    setModalRepoName(repoName);
    setModalOpen(true);
  };

  return (
    <div className="app-shell">
      <Header
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        searchQuery={filters.query}
        onSearchChange={(value) => {
          updateFilters({ query: value });
          if (selectedRepoId) setSelectedRepoId(null);
        }}
        chainFilter={filters.chain}
        onChainChange={(chain) => {
          updateFilters({ chain });
          if (selectedRepoId) setSelectedRepoId(null);
        }}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
        onOpenNewModel={() =>
          openNewModelModal(filters.chain === "bsc" ? "bsc" : "solana", undefined)
        }
        onGoHome={() => {
          setActiveNav("models");
          setSelectedRepoId(null);
          resetFilters();
        }}
      />

      <main className="app-main">
        {activeNav === "models" && selectedRepo ? (
          <ModelRepoView
            repo={selectedRepo}
            isLiked={likedRepos.has(selectedRepo.repoId)}
            onToggleLike={toggleLike}
            onBack={() => setSelectedRepoId(null)}
            onOpenUploadForRepo={(repo) => openNewModelModal(repo.chain, repo.repoId)}
          />
        ) : activeNav === "models" ? (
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
        ) : activeNav === "datasets" ? (
          <DatasetsView query={filters.query} chainFilter={filters.chain} />
        ) : (
          <SpacesView query={filters.query} />
        )}
      </main>

      <NewModelModal
        open={modalOpen}
        initialChain={modalChain}
        initialRepoName={modalRepoName}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}

export default App;
