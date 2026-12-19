import type { CatalogFilterState, ModelRepo } from "../types.ts";

export const DEFAULT_FILTERS: CatalogFilterState = {
  query: "",
  task: null,
  format: null,
  quant: null,
  chain: "all",
  app: null,
  license: null,
  browserRunnableOnly: false,
  weightsReadyOnly: false,
  verifiedOnly: false,
  maxParamsMillions: 3000,
  sort: "trending",
};

export function filterAndSortRepos(
  repos: readonly ModelRepo[],
  filters: CatalogFilterState,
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
    if (filters.weightsReadyOnly && !repo.apps.includes("weights.sol")) return false;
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
      case "recent":
        return (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || b.likes - a.likes;
      case "largest":
        return b.totalBytes - a.totalBytes;
      case "smallest":
        return a.totalBytes - b.totalBytes;
      case "files":
        return b.files.length - a.files.length || b.totalBytes - a.totalBytes;
      case "trending":
      default:
        return b.likes - a.likes || (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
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
  if (filters.weightsReadyOnly) count++;
  if (filters.verifiedOnly) count++;
  if (filters.maxParamsMillions < 3000) count++;
  return count;
}
