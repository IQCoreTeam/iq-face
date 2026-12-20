import type { CatalogFilterState, ModelRepo } from "../types.ts";
import { fileTorrentUrl } from "./links.ts";

export const DEFAULT_FILTERS: CatalogFilterState = {
  query: "",
  task: null,
  format: null,
  quant: null,
  chain: "all",
  app: null,
  license: null,
  browserRunnableOnly: false,
  torrentOnly: false,
  verifiedOnly: false,
  maxParamsMillions: 3000,
  sort: "recent",
};

export function filterAndSortRepos(
  repos: readonly ModelRepo[],
  filters: CatalogFilterState,
  likedRepoIds: ReadonlySet<string> = new Set(),
): ModelRepo[] {
  const q = filters.query.trim().toLowerCase();

  const filtered = repos.filter((repo) => {
    if (filters.chain !== "all" && repo.chain !== filters.chain) return false;
    if (filters.task && repo.task !== filters.task) return false;
    if (filters.format && repo.format !== filters.format) return false;
    if (filters.quant && repo.quant !== filters.quant) return false;
    if (filters.app && !repo.apps.includes(filters.app)) return false;
    if (filters.license && repo.license !== filters.license) return false;
    if (filters.browserRunnableOnly && !repo.browserRunnable) return false;
    if (filters.torrentOnly && !repo.files.some((f) => fileTorrentUrl(f) !== null)) return false;
    if (filters.verifiedOnly && !repo.verified) return false;
    if (filters.maxParamsMillions < 3000 && repo.paramCountMillions > filters.maxParamsMillions) {
      return false;
    }

    if (q) {
      const haystack = [
        repo.repoId,
        repo.org,
        repo.name,
        repo.taskLabel,
        repo.format,
        repo.quant,
        repo.summary,
        repo.architecture,
        repo.license,
        ...repo.tags,
        ...repo.files.map((f) => f.filename),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sort) {
      case "liked":
        return (
          Number(likedRepoIds.has(b.repoId)) - Number(likedRepoIds.has(a.repoId)) ||
          (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
        );
      case "largest":
        return b.totalBytes - a.totalBytes;
      case "smallest":
        return a.totalBytes - b.totalBytes;
      case "files":
        return b.files.length - a.files.length || b.totalBytes - a.totalBytes;
      case "recent":
      default:
        return (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.repoId.localeCompare(b.repoId);
    }
  });
  return sorted;
}

export function countActiveFilters(filters: CatalogFilterState): number {
  let count = 0;
  if (filters.query.trim()) count++;
  if (filters.task) count++;
  if (filters.format) count++;
  if (filters.quant) count++;
  if (filters.chain !== "all") count++;
  if (filters.app) count++;
  if (filters.license) count++;
  if (filters.browserRunnableOnly) count++;
  if (filters.torrentOnly) count++;
  if (filters.verifiedOnly) count++;
  if (filters.maxParamsMillions < 3000) count++;
  return count;
}
