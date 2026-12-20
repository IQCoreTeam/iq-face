import { useEffect, useRef, useState } from "react";
import type { ChainFilter, TopNavSection } from "../types.ts";
import {
  CubeIcon,
  DatabaseIcon,
  IqFaceLogo,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SpacesIcon,
  SunIcon,
} from "./Icons.tsx";

interface HeaderProps {
  readonly activeNav: TopNavSection;
  readonly onSelectNav: (section: TopNavSection) => void;
  readonly searchQuery: string;
  readonly onSearchChange: (value: string) => void;
  readonly chainFilter: ChainFilter;
  readonly onChainChange: (chain: ChainFilter) => void;
  readonly theme: "dark" | "light";
  readonly onToggleTheme: () => void;
  readonly onOpenNewModel: () => void;
  readonly onGoHome: () => void;
}

const CHAIN_OPTIONS: readonly { id: ChainFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "solana", label: "Solana" },
  { id: "bsc", label: "BSC" },
];

export function Header({
  activeNav,
  onSelectNav,
  searchQuery,
  onSearchChange,
  chainFilter,
  onChainChange,
  theme,
  onToggleTheme,
  onOpenNewModel,
  onGoHome,
}: HeaderProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [compactPlaceholder, setCompactPlaceholder] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 520px)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 520px)");
    const sync = () => setCompactPlaceholder(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (event.key === "Escape" && document.activeElement === searchRef.current) {
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <div className="header-left">
          <button
            type="button"
            className="brand-button"
            onClick={onGoHome}
            aria-label="IQ Face home"
          >
            <IqFaceLogo size={32} />
            <span className="brand-name">IQ Face</span>
          </button>

          <label className="header-search" aria-label="Search models, datasets, spaces">
            <span className="header-search-icon">
              <SearchIcon size={15} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="header-search-input"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                compactPlaceholder ? "Search models..." : "Search models, datasets, spaces..."
              }
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className="header-search-kbd" aria-hidden="true">
              ⌘K
            </kbd>
          </label>
        </div>

        <nav className="header-nav" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-link${activeNav === "models" ? " is-active" : ""}`}
            aria-current={activeNav === "models" ? "page" : undefined}
            onClick={() => onSelectNav("models")}
          >
            <CubeIcon size={15} />
            <span>Models</span>
          </button>
          <button
            type="button"
            className={`nav-link${activeNav === "datasets" ? " is-active" : ""}`}
            aria-current={activeNav === "datasets" ? "page" : undefined}
            onClick={() => onSelectNav("datasets")}
          >
            <DatabaseIcon size={15} />
            <span>Datasets</span>
          </button>
          <button
            type="button"
            className={`nav-link${activeNav === "spaces" ? " is-active" : ""}`}
            aria-current={activeNav === "spaces" ? "page" : undefined}
            onClick={() => onSelectNav("spaces")}
          >
            <SpacesIcon size={15} />
            <span>Spaces</span>
          </button>

          <div className="chain-segmented" role="group" aria-label="Blockchain filter">
            {CHAIN_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`chain-seg-btn${chainFilter === opt.id ? " is-active" : ""}`}
                aria-pressed={chainFilter === opt.id}
                onClick={() => onChainChange(opt.id)}
              >
                {opt.id !== "all" && (
                  <span
                    className={`chain-dot chain-dot-${opt.id}`}
                    aria-hidden="true"
                  />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="new-model-cta"
            onClick={onOpenNewModel}
          >
            <PlusIcon size={14} />
            <span className="new-model-cta-label">New Model</span>
          </button>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            {theme === "dark" ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          </button>
        </nav>
      </div>
    </header>
  );
}
