import type { RepoTab, TopNavSection } from "../types.ts";
import { REPO_TAB_IDS } from "../types.ts";

/**
 * Shareable app location. Everything lives in the query string so links work on
 * static IQ Pages hosting (no server rewrites needed):
 *
 *   ?model=kyutai/Pocket-TTS-100M&tab=files&file=Pocket-TTS-100M-LM-Main-INT8.onnx
 *   ?view=datasets
 *   ?dataset=hexgrad/kokoro-82m-voice-embeddings&tab=files
 *   ?view=spaces
 *   ?search=qwen
 */
export interface AppRoute {
  readonly view: TopNavSection;
  readonly repoId: string | null;
  readonly tab: RepoTab;
  readonly file: string | null;
  readonly search: string;
}

export const HOME_ROUTE: AppRoute = {
  view: "models",
  repoId: null,
  tab: "card",
  file: null,
  search: "",
};

const REPO_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._ ()+-]{0,159}$/;
const MAX_FILE_LEN = 255;

export function isValidRepoId(value: unknown): value is string {
  return typeof value === "string" && REPO_ID_RE.test(value.trim());
}

function parseTab(raw: string | null): RepoTab {
  if (!raw) return "card";
  const normalized = raw.trim().toLowerCase();
  if (normalized === "tree" || normalized === "files-and-versions") return "files";
  return (REPO_TAB_IDS as readonly string[]).includes(normalized) ? (normalized as RepoTab) : "card";
}

function parseView(raw: string | null): TopNavSection {
  if (raw === "datasets" || raw === "spaces" || raw === "models") return raw;
  return "models";
}

function cleanFile(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FILE_LEN || /[\u0000-\u001f]/.test(trimmed)) return null;
  return trimmed;
}

/** Parse `location.search` (and legacy `#/org/name` hashes) into a route. */
export function parseRoute(search: string, hash = ""): AppRoute {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const model = params.get("model");
  const dataset = params.get("dataset");
  const searchText = (params.get("search") ?? "").slice(0, 200);

  if (isValidRepoId(model)) {
    return {
      view: "models",
      repoId: model.trim(),
      tab: parseTab(params.get("tab")),
      file: cleanFile(params.get("file")),
      search: searchText,
    };
  }
  if (isValidRepoId(dataset)) {
    return {
      view: "datasets",
      repoId: dataset.trim(),
      tab: parseTab(params.get("tab")),
      file: cleanFile(params.get("file")),
      search: searchText,
    };
  }

  const hashPath = hash.replace(/^#\/?/, "");
  if (hashPath && isValidRepoId(decodeURIComponent(hashPath))) {
    return { ...HOME_ROUTE, repoId: decodeURIComponent(hashPath), search: searchText };
  }

  return { ...HOME_ROUTE, view: parseView(params.get("view")), search: searchText };
}

/** Serialize a route into a `?query` string (empty string for the home page). */
export function buildRouteSearch(route: AppRoute): string {
  const params = new URLSearchParams();
  if (route.repoId) {
    params.set(route.view === "datasets" ? "dataset" : "model", route.repoId);
    if (route.tab !== "card") params.set("tab", route.tab);
    if (route.file && route.tab === "files") params.set("file", route.file);
  } else if (route.view !== "models") {
    params.set("view", route.view);
  }
  if (!route.repoId && route.search.trim()) params.set("search", route.search.trim());
  const query = params.toString().replace(/%2F/g, "/");
  return query ? `?${query}` : "";
}

export function routesEqual(a: AppRoute, b: AppRoute): boolean {
  return buildRouteSearch(a) === buildRouteSearch(b);
}

export function buildRouteTitle(route: AppRoute, brand = "IQ Face"): string {
  if (route.repoId) {
    if (route.tab === "files") {
      return route.file
        ? `${route.file} · ${route.repoId} at main · ${brand}`
        : `${route.repoId} at main · ${brand}`;
    }
    return `${route.repoId} · ${brand}`;
  }
  if (route.view === "datasets") return `Datasets - ${brand}`;
  if (route.view === "spaces") return `Spaces - ${brand}`;
  return `Models - ${brand}`;
}

export function buildShareUrl(route: AppRoute, base: string): string {
  const url = new URL(base);
  url.search = buildRouteSearch(route);
  url.hash = "";
  return url.toString();
}
