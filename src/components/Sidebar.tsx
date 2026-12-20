import { useEffect, useState } from "react";
import { TASK_METADATA, TASK_ORDER } from "../data/verified-catalog.ts";
import { countActiveFilters } from "../lib/filters.ts";
import type {
  CatalogFilterState,
  ChainFilter,
  ModelFormat,
  QuantTag,
  RuntimeAppId,
  SidebarTab,
  TaskId,
} from "../types.ts";
import { ShieldCheckIcon, TaskIcon } from "./Icons.tsx";

interface SidebarProps {
  readonly filters: CatalogFilterState;
  readonly onUpdateFilters: (patch: Partial<CatalogFilterState>) => void;
  readonly onResetFilters: () => void;
  readonly taskCounts: Readonly<Record<TaskId, number>>;
  readonly licenses: readonly string[];
  readonly mobileOpen: boolean;
  readonly onCloseMobile: () => void;
}

const SIDEBAR_TABS: readonly { id: SidebarTab; label: string }[] = [
  { id: "main", label: "Main" },
  { id: "tasks", label: "Tasks" },
  { id: "libraries", label: "Libraries" },
  { id: "chains", label: "Chains" },
  { id: "licenses", label: "Licenses" },
];

const FORMAT_OPTIONS: readonly ModelFormat[] = ["GGUF", "ONNX"];
const QUANT_OPTIONS: readonly QuantTag[] = ["INT8", "Q4_K_M", "Q4", "Q8"];
const APP_OPTIONS: readonly RuntimeAppId[] = [
  "llama.cpp",
  "ONNX Runtime",
  "WebGPU",
  "WASM",
];
const PARAM_STOPS = [50, 100, 350, 500, 1000, 3000] as const;
const PARAM_STOP_LABELS = ["<50M", "100M", "350M", "500M", "1B", "2B+"] as const;

export function Sidebar({
  filters,
  onUpdateFilters,
  onResetFilters,
  taskCounts,
  licenses,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>("main");
  const activeCount = countActiveFilters(filters);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const currentStopIndex = Math.max(
    0,
    PARAM_STOPS.findIndex((stop) => stop >= filters.maxParamsMillions),
  );
  const resolvedStopIndex = currentStopIndex === -1 ? PARAM_STOPS.length - 1 : currentStopIndex;

  const showTasks = activeTab === "main" || activeTab === "tasks";
  const showParams = activeTab === "main";
  const showLibraries = activeTab === "main" || activeTab === "libraries";
  const showApps = activeTab === "main" || activeTab === "libraries";
  const showChains = activeTab === "main" || activeTab === "chains";
  const showLicenses = activeTab === "licenses";

  return (
    <aside
      className={`catalog-sidebar${mobileOpen ? " is-mobile-open" : ""}`}
      aria-label="Model filters"
    >
      <div className="sidebar-mobile-header">
        <span className="sidebar-mobile-title">Filter Models</span>
        <button type="button" className="sidebar-close-btn" onClick={onCloseMobile}>
          Done
        </button>
      </div>

      <div className="sidebar-subtabs" role="tablist" aria-label="Filter categories">
        {SIDEBAR_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`sidebar-subtab${activeTab === tab.id ? " is-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeCount > 0 && (
        <div className="sidebar-reset-row">
          <span className="sidebar-active-label">
            {activeCount} active filter{activeCount === 1 ? "" : "s"}
          </span>
          <button type="button" className="sidebar-reset-btn" onClick={onResetFilters}>
            Reset all
          </button>
        </div>
      )}

      {showTasks && (
        <section className="sidebar-section" aria-label="Tasks">
          <h2 className="sidebar-heading">Tasks</h2>
          <div className="pill-wrap">
            {TASK_ORDER.map((taskId) => {
              const meta = TASK_METADATA[taskId];
              const active = filters.task === taskId;
              const count = taskCounts[taskId] ?? 0;
              return (
                <button
                  key={taskId}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ task: active ? null : taskId })}
                >
                  <span
                    className="pill-icon-well"
                    style={{ backgroundColor: meta.tintBg, color: meta.color }}
                  >
                    <TaskIcon task={taskId} />
                  </span>
                  <span className="pill-label">{meta.label}</span>
                  <span className="pill-count">{count}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {showParams && (
        <section className="sidebar-section" aria-label="Parameters">
          <div className="sidebar-heading-row">
            <h2 className="sidebar-heading">Parameters</h2>
            <span className="param-readout">
              {resolvedStopIndex === PARAM_STOPS.length - 1
                ? "All sizes"
                : `Up to ${PARAM_STOP_LABELS[resolvedStopIndex]}`}
            </span>
          </div>
          <div className="param-slider-box">
            <div className="param-stop-labels" aria-hidden="true">
              {PARAM_STOP_LABELS.map((label, idx) => (
                <span
                  key={label}
                  className={`param-stop-label${idx === resolvedStopIndex ? " is-active" : ""}`}
                >
                  {label}
                </span>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={PARAM_STOPS.length - 1}
              step={1}
              value={resolvedStopIndex}
              aria-label="Maximum model parameters"
              className="hf-range-slider"
              onChange={(e) => {
                const idx = Number(e.target.value);
                onUpdateFilters({ maxParamsMillions: PARAM_STOPS[idx] ?? 3000 });
              }}
            />
          </div>
        </section>
      )}

      {showLibraries && (
        <section className="sidebar-section" aria-label="Formats and Quantization">
          <h2 className="sidebar-heading">Libraries & Quant</h2>
          <div className="pill-wrap">
            {FORMAT_OPTIONS.map((fmt) => {
              const active = filters.format === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ format: active ? null : fmt })}
                >
                  <span className={`pill-mono-dot dot-${fmt.toLowerCase()}`} aria-hidden="true" />
                  <span className="pill-label">{fmt}</span>
                </button>
              );
            })}
            {QUANT_OPTIONS.map((q) => {
              const active = filters.quant === q;
              return (
                <button
                  key={q}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ quant: active ? null : q })}
                >
                  <span className="pill-label mono-text">{q}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {showApps && (
        <section className="sidebar-section" aria-label="Runtimes">
          <h2 className="sidebar-heading">Runtimes</h2>
          <div className="pill-wrap">
            {APP_OPTIONS.map((app) => {
              const active = filters.app === app;
              return (
                <button
                  key={app}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ app: active ? null : app })}
                >
                  <span className="pill-label">{app}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {showChains && (
        <section className="sidebar-section" aria-label="Chains and Verification">
          <h2 className="sidebar-heading">Chains & Proof</h2>
          <div className="pill-wrap">
            {(
              [
                { id: "solana", label: "Solana IQ" },
                { id: "bsc", label: "BSC IQ" },
              ] as readonly { id: ChainFilter; label: string }[]
            ).map((chain) => {
              const active = filters.chain === chain.id;
              return (
                <button
                  key={chain.id}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ chain: active ? "all" : chain.id })}
                >
                  <span className={`chain-dot chain-dot-${chain.id}`} aria-hidden="true" />
                  <span className="pill-label">{chain.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              className={`hf-filter-pill${filters.verifiedOnly ? " is-selected" : ""}`}
              aria-pressed={filters.verifiedOnly}
              onClick={() => onUpdateFilters({ verifiedOnly: !filters.verifiedOnly })}
            >
              <span className="pill-verified-icon">
                <ShieldCheckIcon size={12} />
              </span>
              <span className="pill-label">SHA-256 Verified</span>
            </button>
          </div>
        </section>
      )}

      {showLicenses && (
        <section className="sidebar-section" aria-label="Licenses">
          <h2 className="sidebar-heading">Licenses</h2>
          <div className="pill-wrap">
            {licenses.map((lic) => {
              const active = filters.license === lic;
              return (
                <button
                  key={lic}
                  type="button"
                  className={`hf-filter-pill${active ? " is-selected" : ""}`}
                  aria-pressed={active}
                  onClick={() => onUpdateFilters({ license: active ? null : lic })}
                >
                  <span className="pill-label">{lic}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </aside>
  );
}
