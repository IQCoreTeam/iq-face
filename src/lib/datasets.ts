import { CURATED_DATASET_SEEDS, curatedSeedToFiles } from "../data/datasets-catalog.ts";
import { ALL_VERIFIED_FILES } from "../data/verified-catalog.ts";
import type { ChainFilter, ModelFileEntry, OnChainDataset, RawBoardArchiveRow } from "../types.ts";
import { isAiModelRow } from "./grouping.ts";
import { isValidSha256 } from "./links.ts";

/** TempleOS ISO as last read from the live board (kept so the archive still lists offline). */
const TEMPLEOS_SNAPSHOT: RawBoardArchiveRow = {
  chain: "solana",
  manifestSig: "5VoD1scZEaVCVi8LFzrm7qortBjbKdnedeT7AQjPAQFiV1ZPEqDeurtULnU9cF3o26uWpvSzMGQTTEgAqtWQRfCf",
  sourceSig: "2ENm8Sr4Kd9YirXov4gFmvB6UFXXXCpeFHcdWh3i5AwkotSkEMQ5xkdG9r3VGSPrAnSwkce2K7fySqbQiQk59598",
  name: "TempleOS.ISO",
  bytes: 17_350_656,
  mime: "application/x-iso9660-image",
  sha256: "5d0fc944e5d89c155c0fc17c148646715bc1db6fa5750c0b913772cfec19ba26",
  infoHash: "60ff9bd9f6a54bf0009ff90575ea123f11ea4254",
  category: "application",
  summary: "TempleOS ISO disk image inscribed on Solana via IQ Code-In",
  blockTime: 1796951359,
  signer: "Axo6KLwdT9ecCMMT3DMQTh67xxoiGdpusJwZdVoGJGLW",
  hasPieces: true,
  hasSourceSig: true,
};

const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  video: "Video",
  audio: "Audio",
  image: "Images",
  application: "Software",
  archive: "Archives",
  document: "Documents",
  text: "Text",
  data: "Data",
};

export function labelForBoardCategory(category: string | undefined): string {
  const key = (category ?? "").trim().toLowerCase();
  if (!key) return "Uncategorized";
  return CATEGORY_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

export function slugifyDatasetName(filename: string): string {
  const stem = filename.replace(/\.[A-Za-z0-9]{1,8}$/, "");
  const slug = stem
    .normalize("NFKD")
    .replace(/[^\w.()+ -]+/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return slug || "archive";
}

function rowToFile(row: RawBoardArchiveRow, role: string): ModelFileEntry {
  return {
    id: `board-${row.manifestSig.slice(0, 16)}`,
    filename: row.name,
    role,
    bytes: row.bytes,
    sha256: row.sha256,
    sourceSig: row.sourceSig,
    manifestSig: row.manifestSig,
    infoHash: row.infoHash,
    chain: row.chain,
    mime: row.mime,
    blockTime: row.blockTime,
    signer: row.signer,
    hasTorrentSeed: row.hasPieces,
    fromLiveBoard: true,
    ...(row.hasSourceSig ? {} : { noMediaPayload: true }),
  };
}

function shaKey(chain: string, sha: string) {
  return `${chain}:${sha.toLowerCase()}`;
}

/** Keep the newest row per (chain, sha256); rows without a digest key on their manifest sig. */
export function dedupeBoardRows(rows: readonly RawBoardArchiveRow[]): RawBoardArchiveRow[] {
  const map = new Map<string, RawBoardArchiveRow>();
  for (const row of rows) {
    const key = isValidSha256(row.sha256) ? shaKey(row.chain, row.sha256) : `${row.chain}:sig:${row.manifestSig}`;
    const existing = map.get(key);
    if (!existing || (row.blockTime ?? 0) > (existing.blockTime ?? 0)) map.set(key, row);
  }
  return [...map.values()];
}

/**
 * Build the Datasets catalog: curated multi-file datasets plus every live
 * non-model archive on the board (videos, ISOs, text, ...), one dataset per
 * unique SHA-256. Live rows that match a curated file enrich it with the
 * manifest signature, infohash and block time.
 */
export function buildDatasetCatalog(liveRows: readonly RawBoardArchiveRow[]): OnChainDataset[] {
  const verifiedBySha = new Map<string, ModelFileEntry>();
  for (const file of ALL_VERIFIED_FILES) {
    if (isValidSha256(file.sha256)) verifiedBySha.set(shaKey(file.chain, file.sha256), file);
  }

  const curated = CURATED_DATASET_SEEDS.map((seed) => {
    const files = curatedSeedToFiles(seed).map((file) => {
      const known = verifiedBySha.get(shaKey(file.chain, file.sha256));
      return known
        ? {
          ...file,
          blockTime: known.blockTime ?? file.blockTime,
          manifestSig: known.manifestSig,
          infoHash: known.infoHash,
          hasTorrentSeed: known.hasTorrentSeed,
        }
        : file;
    });
    return { seed, files };
  });

  const curatedFileIndex = new Map<string, { datasetIdx: number; fileIdx: number }>();
  curated.forEach((entry, datasetIdx) => {
    entry.files.forEach((file, fileIdx) => curatedFileIndex.set(shaKey(file.chain, file.sha256), { datasetIdx, fileIdx }));
  });

  const nonModelRows = dedupeBoardRows([
    TEMPLEOS_SNAPSHOT,
    ...liveRows.filter((row) => !isAiModelRow(row)),
  ]);

  const live: OnChainDataset[] = [];
  for (const row of nonModelRows) {
    const hit = isValidSha256(row.sha256) ? curatedFileIndex.get(shaKey(row.chain, row.sha256)) : undefined;
    if (hit) {
      const entry = curated[hit.datasetIdx]!;
      const current = entry.files[hit.fileIdx]!;
      entry.files[hit.fileIdx] = {
        ...current,
        manifestSig: row.manifestSig,
        infoHash: row.infoHash ?? current.infoHash,
        blockTime: row.blockTime ?? current.blockTime,
        hasTorrentSeed: row.hasPieces || current.hasTorrentSeed,
        fromLiveBoard: true,
      };
      continue;
    }
    const category = labelForBoardCategory(row.category);
    const file = rowToFile(row, category);
    live.push({
      id: `board-${row.chain}-${row.manifestSig.slice(0, 16)}`,
      org: "iq-board",
      name: slugifyDatasetName(row.name),
      repoId: `iq-board/${slugifyDatasetName(row.name)}`,
      category,
      chain: row.chain,
      summary: row.summary?.trim() || `${row.name} (${row.mime}) published to the shared IQ board.`,
      license: "Not specified",
      origin: "live-board",
      files: [file],
      totalBytes: row.bytes,
      updatedAt: row.blockTime,
      verified: isValidSha256(row.sha256),
    });
  }

  const curatedDatasets: OnChainDataset[] = curated.map(({ seed, files }) => {
    const times = files.map((f) => f.blockTime).filter((t): t is number => typeof t === "number" && t > 0);
    return {
      id: seed.id,
      org: seed.org,
      name: seed.name,
      repoId: `${seed.org}/${seed.name}`,
      category: seed.category,
      chain: "solana",
      summary: seed.summary,
      license: seed.license,
      origin: "curated",
      files,
      totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
      updatedAt: times.length ? Math.max(...times) : null,
      verified: files.every((f) => isValidSha256(f.sha256)),
    };
  });

  // Ensure repo ids stay unique even if two live archives share a filename stem.
  const seen = new Map<string, number>();
  const all = [...curatedDatasets, ...live.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))];
  return all.map((ds) => {
    const count = seen.get(ds.repoId) ?? 0;
    seen.set(ds.repoId, count + 1);
    if (count === 0) return ds;
    const name = `${ds.name}-${count + 1}`;
    return { ...ds, name, repoId: `${ds.org}/${name}` };
  });
}

export interface DatasetFilter {
  readonly query: string;
  readonly chain: ChainFilter;
  readonly category: string | null;
}

export function filterDatasets(datasets: readonly OnChainDataset[], filter: DatasetFilter): OnChainDataset[] {
  const q = filter.query.trim().toLowerCase();
  return datasets.filter((ds) => {
    if (filter.chain !== "all" && ds.chain !== filter.chain) return false;
    if (filter.category && ds.category !== filter.category) return false;
    if (!q) return true;
    return [ds.repoId, ds.category, ds.summary, ...ds.files.map((f) => f.filename)]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

export function datasetCategories(datasets: readonly OnChainDataset[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const ds of datasets) counts.set(ds.category, (counts.get(ds.category) ?? 0) + 1);
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
