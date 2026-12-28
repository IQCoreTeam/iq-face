import { describe, expect, it } from "vitest";
import { VERIFIED_SPACES } from "../src/data/spaces-catalog.ts";
import { VERIFIED_MODEL_REPOS } from "../src/data/verified-catalog.ts";
import {
  BSC_DEFAULT_GAS_PRICE_WEI,
  detectFileSpec,
  detectPrimaryRepoFormat,
  estimateBscIqCost,
  estimateSolanaIqCost,
  formatGwei,
} from "../src/lib/cost-estimator.ts";
import { buildDatasetCatalog, datasetCategories, filterDatasets } from "../src/lib/datasets.ts";
import { countActiveFilters, DEFAULT_FILTERS, filterAndSortRepos } from "../src/lib/filters.ts";
import { downloadOnChainFile } from "../src/lib/download.ts";
import {
  fetchLiveOnChainCatalog,
  inspectGatewayDigest,
  parseBscGatewayRows,
  parseRetryAfterMs,
  parseSolanaGatewayRows,
  resolveMediaUrl,
  resolveTorrentUrl,
} from "../src/lib/gateway.ts";
import { buildGroupedModelCatalog, inferCommunityGroupKey, isAiModelRow } from "../src/lib/grouping.ts";
import {
  buildExplorerTxUrl,
  buildGatewayMediaUrl,
  buildGatewayTableUrl,
  buildGatewayViewUrl,
  buildInscribeHandoffUrl,
  buildTorrentWebSeedUrl,
  buildWebSeedMagnetUri,
  DEFAULT_GATEWAY,
  DEFAULT_GATEWAY_POOL,
  fileTorrentUrl,
  formatBytes,
  GATEWAY_POOL,
  resolveGatewayPool,
  shortHash,
  SOLANA_BOARD_PDA,
} from "../src/lib/links.ts";
import { FEATURE_PROGRAM_ID, isFeatureAccountActive, parseHexQuantity } from "../src/lib/live-quotes.ts";
import { buildV7ManifestDraft, hashBlob, validateRepoPart } from "../src/lib/manifest.ts";
import {
  buildRouteSearch,
  buildRouteTitle,
  buildShareUrl,
  HOME_ROUTE,
  parseRoute,
} from "../src/lib/routing.ts";
import {
  chooseVerifyMode,
  parseGatewayDigest,
  sha256Hex,
  verifyOnChainFile,
} from "../src/lib/verify.ts";
import {
  BSC_CHAIN_ID,
  BSC_CHAIN_ID_HEX,
  connectEvmWallet,
  createEvmWalletRegistry,
  createSolanaWalletRegistry,
  describeWalletError,
  ensureBscChain,
  type Eip1193Provider,
} from "../src/lib/wallets.ts";
import type { RawBoardArchiveRow } from "../src/types.ts";

describe("multi-file model grouping and live gateway merge", () => {
  it("groups multi-file verified Solana repos cleanly with accurate totals", () => {
    const repos = buildGroupedModelCatalog([]);
    const pocket = repos.find((r) => r.repoId === "kyutai/Pocket-TTS-100M");
    const lfmVl = repos.find((r) => r.repoId === "LiquidAI/LFM2-VL-450M");
    const moonshine = repos.find((r) => r.repoId === "UsefulSensors/Moonshine-Tiny");
    const sdxs = repos.find((r) => r.repoId === "IDKiro/SDXS-512-DreamShaper");

    expect(pocket).toBeDefined();
    expect(pocket!.files.length).toBe(6);
    expect(pocket!.files.some((f) => f.filename.includes("LM-Main"))).toBe(true);
    expect(pocket!.files.some((f) => f.filename.includes("Mimi-Encoder"))).toBe(true);
    expect(pocket!.files.some((f) => f.filename.includes("Mimi-Decoder"))).toBe(true);
    expect(pocket!.totalBytes).toBe(
      76_341_079 + 22_684_077 + 20_779_616 + 16_388_344 + 9_962_530 + 124_440,
    );

    expect(lfmVl!.files.length).toBe(7);
    expect(moonshine!.files.length).toBe(3);
    expect(sdxs!.files.length).toBe(6);
    expect(VERIFIED_SPACES.every((s) => !s.url.includes("weights.sol"))).toBe(true);
  });

  it("deduplicates duplicate SHA-256 live board entries and excludes non-model media", () => {
    const duplicateQwenOlder: RawBoardArchiveRow = {
      chain: "solana",
      manifestSig: "4v6UsHn1663rLnv6iHfC35znt5MdzVNuY8rrVuyhMyc57JFYKi1Xb9fmw4QZFcw7LK8U1MA6FHsQ3Kg9Gci7V7t1",
      sourceSig: "2dSTQLHromrBeyLTNkZ9uGnefkLXbLBpSWTndAXtxh1Qp6oPKSqfcUu1GsVQnkjibHzQ2oszdBVXuTWxAxskeGup",
      name: "Huihui-Qwen3.5-0.8B-abliterated.Q4_K_M.gguf",
      bytes: 527_503_840,
      mime: "application/octet-stream",
      sha256: "411e0f945a5d57c63f33bcb5bfa4d5c2711d1ce28cb7635201ac0c311a7dfdf0",
      category: "models",
      blockTime: 1796973575,
      hasPieces: true,
      hasSourceSig: true,
    };
    const duplicateQwenNewer: RawBoardArchiveRow = {
      ...duplicateQwenOlder,
      manifestSig: "5d37E3F4YY3p1Vo6KzrpwQkwyNpfVXbCdpF37okGBPSMMfKTRDT71FfakyLPLKA24A4TGxyx8akNhvhP2YFhwmuW",
      sourceSig: "3XMJhJnk5r53e33f8is93KPQyFaHxMQU3MiYA6GVGc9GAcDDSw93sBUBvwPsBGj884oNnGYHAHGZWtHvRykHDTjM",
      blockTime: 1796980325,
    };
    const videoRow: RawBoardArchiveRow = {
      chain: "solana",
      manifestSig: "3QN3poFxf2D8dWr2eFq8uNmmEzKfX5v4daSh36xgzLTC7zuAP3UcPHBjNqXPBGwbctPyKHpBb2qh9jLwPoNz5yLE",
      sourceSig: "5U76aZa8RrdssQeV97n2RhW1QaSbSC5pvsJHjgiatYJa48UQEKoq1ZYQxYTSpQhRei5Kq4hskySHTj4xwwW4hvaD",
      name: "Pokemon - The First Movie 1998.mp4",
      bytes: 95_421_303,
      mime: "video/mp4",
      sha256: "7b68e759ff6036a6da783d16d1512c47603a6729ef4e4d66e21b1b60aaa375be",
      category: "video",
      blockTime: 1797027115,
      hasPieces: true,
      hasSourceSig: true,
    };

    expect(isAiModelRow(videoRow)).toBe(false);
    expect(isAiModelRow(duplicateQwenNewer)).toBe(true);

    const repos = buildGroupedModelCatalog([duplicateQwenOlder, duplicateQwenNewer, videoRow]);
    expect(repos.length).toBe(VERIFIED_MODEL_REPOS.length);
    const qwen08 = repos.find((r) => r.repoId === "huihui-ai/Huihui-Qwen3.5-0.8B-abliterated")!;
    expect(qwen08.files.length).toBe(1);
    expect(qwen08.files[0]!.sourceSig).toBe(duplicateQwenNewer.sourceSig);
    expect(qwen08.files[0]!.fromLiveBoard).toBe(true);
  });

  it("groups multi-file community models discovered live on BSC into one repo", () => {
    const encRow: RawBoardArchiveRow = {
      chain: "bsc",
      manifestSig: "0x" + "11".repeat(32),
      sourceSig: "0x" + "22".repeat(32),
      name: "Whisper-Tiny-Encoder-INT8.onnx",
      bytes: 12_000_000,
      mime: "application/octet-stream",
      sha256: "a".repeat(64),
      category: "models",
      summary: "Speech-to-text encoder on BSC",
      blockTime: 1797600001,
      hasPieces: true,
      hasSourceSig: true,
    };
    const decRow: RawBoardArchiveRow = {
      chain: "bsc",
      manifestSig: "0x" + "33".repeat(32),
      sourceSig: "0x" + "44".repeat(32),
      name: "Whisper-Tiny-Decoder-INT8.onnx",
      bytes: 28_000_000,
      mime: "application/octet-stream",
      sha256: "b".repeat(64),
      category: "models",
      summary: "Speech-to-text decoder on BSC",
      blockTime: 1797600050,
      hasPieces: true,
      hasSourceSig: true,
    };

    expect(inferCommunityGroupKey(encRow.name)).toEqual({
      org: "community",
      repoName: "Whisper-Tiny",
      role: "Encoder",
    });

    const repos = buildGroupedModelCatalog([encRow, decRow]);
    const bscWhisper = repos.find((r) => r.chain === "bsc" && r.name === "Whisper-Tiny");
    expect(bscWhisper).toBeDefined();
    expect(bscWhisper!.files.length).toBe(2);
    expect(bscWhisper!.totalBytes).toBe(40_000_000);
    expect(bscWhisper!.task).toBe("speech-to-text");
  });

  it("parses base64 Solana gateway table rows and BSC gateway rows", () => {
    const solManifest = {
      version: 7,
      name: "Test-Model-Q4_K_M.gguf",
      bytes: 10_000_000,
      mime: "application/octet-stream",
      sha256: "c".repeat(64),
      sourceSig: "2BBysUe45Av3p3CgzpH59DQFz4BQ9hrL4G2Znk3Cc1VrsudcLq26u9mQcpFy8ABb2Wq8nPjctKxkc5VFcD42aFR6",
      category: "models",
      torrent: { info_hash: "7be10741018ceeb1791ea46309b7361bcf70e5eb", pieces: "AAAA" },
    };
    const solPayload = {
      rows: [
        {
          __txSignature: "5af4QiQBbyUGGS3m8JFHrtHec3CPkmRb7NjSUfnD1U2vcpUuVyMvarXfu4QyRH7ajwqCuKXfmsiAJ6kVZk32Kk5r",
          __blockTime: 1797500000,
          body: Buffer.from(JSON.stringify(solManifest)).toString("base64"),
        },
      ],
    };
    const parsedSol = parseSolanaGatewayRows(solPayload);
    expect(parsedSol).toHaveLength(1);
    expect(parsedSol[0]!.name).toBe("Test-Model-Q4_K_M.gguf");
    expect(parsedSol[0]!.hasPieces).toBe(true);
    expect(parsedSol[0]!.hasSourceSig).toBe(true);

    const parsedBsc = parseBscGatewayRows({
      rows: [
        {
          __txHash: "0x" + "ab".repeat(32),
          __blockTime: 1797500100,
          kind: "forever-magnet",
          chain: "bsc",
          name: "Mini-ONNX-INT8.onnx",
          bytes: 5_000_000,
          mime: "application/octet-stream",
          sha256: "d".repeat(64),
          sourceTxHash: "0x" + "cd".repeat(32),
          category: "models",
        },
      ],
    });
    expect(parsedBsc).toHaveLength(1);
    expect(parsedBsc[0]!.chain).toBe("bsc");
    expect(parsedBsc[0]!.sourceSig).toBe("0x" + "cd".repeat(32));
    expect(parsedBsc[0]!.hasSourceSig).toBe(true);
  });
});

describe("deep URL routing", () => {
  it("parses and serializes model, file, dataset, spaces, and search routes", () => {
    const modelFileRoute = parseRoute("?model=kyutai/Pocket-TTS-100M&tab=files&file=Pocket-TTS-100M-LM-Main-INT8.onnx");
    expect(modelFileRoute).toEqual({
      view: "models",
      repoId: "kyutai/Pocket-TTS-100M",
      tab: "files",
      file: "Pocket-TTS-100M-LM-Main-INT8.onnx",
      search: "",
    });
    expect(buildRouteSearch(modelFileRoute)).toBe(
      "?model=kyutai/Pocket-TTS-100M&tab=files&file=Pocket-TTS-100M-LM-Main-INT8.onnx",
    );
    expect(buildRouteTitle(modelFileRoute)).toBe(
      "Pocket-TTS-100M-LM-Main-INT8.onnx · kyutai/Pocket-TTS-100M at main · IQ Face",
    );

    expect(parseRoute("?view=spaces")).toEqual({ ...HOME_ROUTE, view: "spaces" });
    expect(buildRouteSearch({ ...HOME_ROUTE, view: "spaces" })).toBe("?view=spaces");
    expect(buildRouteTitle({ ...HOME_ROUTE, view: "spaces" })).toBe("Spaces - IQ Face");

    const dsRoute = parseRoute("?dataset=hexgrad/kokoro-82m-voice-embeddings&tab=files");
    expect(dsRoute.view).toBe("datasets");
    expect(dsRoute.repoId).toBe("hexgrad/kokoro-82m-voice-embeddings");
    expect(buildRouteSearch(dsRoute)).toBe("?dataset=hexgrad/kokoro-82m-voice-embeddings&tab=files");

    // Reject malformed repo IDs gracefully
    expect(parseRoute("?model=../../etc/passwd").repoId).toBeNull();
    // Legacy hash support
    expect(parseRoute("", "#/LiquidAI/LFM2-350M").repoId).toBe("LiquidAI/LFM2-350M");
    expect(buildShareUrl({ ...HOME_ROUTE, repoId: "LiquidAI/LFM2-350M", tab: "proof" }, "https://iqface.sol.site/index.html")).toBe(
      "https://iqface.sol.site/index.html?model=LiquidAI/LFM2-350M&tab=proof",
    );
  });
});

describe("task, format, quantization, chain, runtime, and search filtering", () => {
  it("filters by task, format, quant, runtime, torrent, search, and parameter ceiling", () => {
    const repos = buildGroupedModelCatalog([]);

    const ttsRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, task: "text-to-speech" });
    expect(ttsRepos.map((r) => r.name)).toEqual(
      expect.arrayContaining(["Pocket-TTS-100M", "Kokoro-82M-v1.0", "KittenTTS-Nano-0.8"]),
    );

    const ggufRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, format: "GGUF" });
    expect(ggufRepos.every((r) => r.format === "GGUF")).toBe(true);
    expect(ggufRepos.length).toBe(3);

    const llamaRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, app: "llama.cpp" });
    expect(llamaRepos.length).toBe(3);

    const torrentRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, torrentOnly: true });
    expect(torrentRepos.length).toBeGreaterThanOrEqual(8);

    const searchVision = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, query: "siglip2" });
    expect(searchVision.map((r) => r.repoId)).toEqual(["LiquidAI/LFM2-VL-450M"]);

    const liked = new Set(["xinntao/Real-ESRGAN-x4"]);
    const sortedByLiked = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "liked" }, liked);
    expect(sortedByLiked[0]!.repoId).toBe("xinntao/Real-ESRGAN-x4");

    expect(
      countActiveFilters({
        ...DEFAULT_FILTERS,
        task: "vision",
        format: "ONNX",
        query: "lfm2",
      }),
    ).toBe(3);
  });

  it("sorts models by largest, smallest, and file count", () => {
    const repos = buildGroupedModelCatalog([]);
    expect(filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "largest" })[0]!.repoId).toBe(
      "huihui-ai/Huihui-Qwen3.5-2B-abliterated",
    );
    expect(filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "smallest" })[0]!.repoId).toBe(
      "xinntao/Real-ESRGAN-x4",
    );
    expect(filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "files" })[0]!.repoId).toBe(
      "LiquidAI/LFM2-VL-450M",
    );
  });
});

describe("live datasets and non-model board archives", () => {
  it("combines curated datasets with live non-model archives and deduplicates by SHA-256", () => {
    const videoOld: RawBoardArchiveRow = {
      chain: "solana",
      manifestSig: "5LzovNAx7Lp3BJCwVbgvGY3W7P1vBd3REHMmagvY1wWmuxpF2UGquxpBN618r4nM4eUE5UsBpPGENqnxVYnqi4s5",
      sourceSig: "2A4ey3od2ViCGpvGAiqSjhxcQ4qmhEXCrD5PR84g2hLuDKaKdhRSd3CRE1fgHEL4Hf6NETq56wYszuLxrjhWLbsb",
      name: "Sample Video (Old).mp4",
      bytes: 25_720_185,
      mime: "video/mp4",
      sha256: "ec8d90043cf43622802db98ff60544da515252cdb44cdeda34b5e5a5d57d5b0a",
      infoHash: "752e739ab1698e2af0e94e88617960e810f88789",
      category: "video",
      blockTime: 1797026353,
      hasPieces: true,
      hasSourceSig: true,
    };
    const videoNew: RawBoardArchiveRow = {
      ...videoOld,
      manifestSig: "4X8S3kzYZAf7TEvCnyrzZkqpWXLELb87Ym45faSBnULDW49MCmvXV31jxyVyYQiJEVDMEADyXdpNXhJLNMRHqHN2",
      name: "Sample Video New.mp4",
      blockTime: 1797027171,
    };
    const inlineSmoke: RawBoardArchiveRow = {
      chain: "solana",
      manifestSig: "3QdnkcVGNZDVcmeH1gT9o41rcTqsFqRdqsmMkErnGxRpRmFUD5qskGuvLJktjMSWHtfCUPNw4JqnhWvriihY1Fwf",
      sourceSig: "3QdnkcVGNZDVcmeH1gT9o41rcTqsFqRdqsmMkErnGxRpRmFUD5qskGuvLJktjMSWHtfCUPNw4JqnhWvriihY1Fwf",
      name: "fm-mainnet-smoke.txt",
      bytes: 34,
      mime: "text/plain",
      sha256: "82e757aa5a99656a881e1ff20a13c89ec0fed39d1c04cf80c7f133c51018d9ae",
      blockTime: 1795160333,
      hasPieces: false,
      hasSourceSig: false,
    };

    const datasets = buildDatasetCatalog([videoOld, videoNew, inlineSmoke]);
    const videos = datasets.filter((d) => d.category === "Video");
    expect(videos).toHaveLength(1);
    expect(videos[0]!.files[0]!.filename).toBe("Sample Video New.mp4");
    const smoke = datasets.find((d) => d.files[0]!.filename === "fm-mainnet-smoke.txt");
    expect(smoke?.files[0]!.noMediaPayload).toBe(true);

    const kokoro = datasets.find((d) => d.id === "kokoro-82m-voice-embeddings")!;
    expect(kokoro.files).toHaveLength(7);
    expect(datasetCategories(datasets).some((c) => c.label === "Audio embeddings")).toBe(true);
    expect(filterDatasets(datasets, { query: "kokoro", chain: "solana", category: null })).toHaveLength(1);
    expect(filterDatasets(datasets, { query: "", chain: "bsc", category: null })).toHaveLength(0);
  });
});

describe("gateway, explorer, and strict WebSeed link builders", () => {
  const sampleSig = "5QB5JBdH5ydaYJZYFx453xgZ8nswq14xgEF1HqG4spyDaJtbusTPjk4HJNSkhEWEo87w6zWWfXFPJ9yXZDF8Ju9H";
  const sampleManifest = "4e5umH7JpNn4SJy5Z1uiQeVJz14BnLAwEagK9maSVCb2GAxbKhag5CFHYqMcXPAfdSjFVWoR2c2FuqSkrjtfMUpy";
  const sampleBscTx = "0x" + "ef".repeat(32);

  it("builds valid Solana and BSC gateway media, view, table, explorer, and WebSeed URLs", () => {
    expect(DEFAULT_GATEWAY_POOL).toEqual([
      "https://gateway.iqlabs.dev",
      "https://gateway.solanainternet.com",
    ]);
    expect(GATEWAY_POOL).toEqual([
      "https://gateway.solanainternet.com",
      "https://gateway.iqlabs.dev",
    ]);
    expect(DEFAULT_GATEWAY).toBe("https://gateway.solanainternet.com");
    expect(buildGatewayMediaUrl(sampleSig, "solana")).toBe(
      `${DEFAULT_GATEWAY}/media/${sampleSig}`,
    );
    expect(buildGatewayMediaUrl(sampleSig, "solana", "https://gateway.iqlabs.dev")).toBe(
      `https://gateway.iqlabs.dev/media/${sampleSig}`,
    );
    expect(buildGatewayMediaUrl(sampleBscTx, "bsc")).toBe(
      `${DEFAULT_GATEWAY}/media/${sampleBscTx}?network=bsc`,
    );
    expect(buildGatewayViewUrl(sampleManifest, "solana")).toBe(
      `${DEFAULT_GATEWAY}/view/${sampleManifest}`,
    );
    expect(buildGatewayTableUrl("solana")).toBe(
      `${DEFAULT_GATEWAY}/table/${SOLANA_BOARD_PDA}/rows?limit=100`,
    );
    expect(buildGatewayTableUrl("bsc")).toContain("network=bsc");
    expect(buildExplorerTxUrl(sampleSig, "solana")).toBe(`https://solscan.io/tx/${sampleSig}`);
    expect(buildExplorerTxUrl(sampleBscTx, "bsc")).toBe(`https://bscscan.com/tx/${sampleBscTx}`);
    expect(buildTorrentWebSeedUrl(sampleManifest)).toBe(
      `${DEFAULT_GATEWAY}/torrent/${sampleManifest}.torrent`,
    );
    expect(buildInscribeHandoffUrl()).toBe("https://inscribe.codes/");

    const qwenRepo = VERIFIED_MODEL_REPOS.find(
      (r) => r.repoId === "huihui-ai/Huihui-Qwen3.5-2B-abliterated",
    )!;
    expect(fileTorrentUrl(qwenRepo.files[0]!)).toBe(buildTorrentWebSeedUrl(sampleManifest));
    const magnet = buildWebSeedMagnetUri(qwenRepo.files[0]!);
    expect(magnet).toContain("magnet:?xt=urn:btih:b40b2f2ee3ac03e25c6abc174fae945bb70dab31");
    expect(magnet).toContain("xs=");
    const mediaOnlyMagnet = buildWebSeedMagnetUri(
      qwenRepo.files[0]!,
      "https://gateway.solanainternet.com",
      null,
    );
    expect(mediaOnlyMagnet).toContain("ws=https%3A%2F%2Fgateway.solanainternet.com%2Fmedia%2F");
    expect(mediaOnlyMagnet).not.toContain("xs=");
    expect(mediaOnlyMagnet).not.toContain("tr=");

    const pocketRepo = VERIFIED_MODEL_REPOS.find((r) => r.repoId === "kyutai/Pocket-TTS-100M")!;
    const companion = pocketRepo.files.find((f) => !f.infoHash)!;
    expect(fileTorrentUrl(companion)).toBeNull();
    expect(buildWebSeedMagnetUri(companion)).toBeNull();

    // BSC manifests must not fabricate a Solana /torrent/ URL
    expect(
      fileTorrentUrl({ chain: "bsc", manifestSig: sampleBscTx, infoHash: "a".repeat(40) }),
    ).toBeNull();

    expect(formatBytes(1_270_809_024)).toBe("1.18 GiB");
    expect(shortHash(sampleSig, 6, 4)).toBe("5QB5JB...Ju9H");
  });
});

describe("live SHA-256 verifier (Web Crypto + HEAD digest fallback)", () => {
  it("hashes payloads client-side with Web Crypto and verifies HEAD headers for large files", async () => {
    const payload = new TextEncoder().encode("iq-face-verified-weights");
    const expected = await sha256Hex(payload);

    expect(chooseVerifyMode(payload.byteLength)).toBe("full");
    expect(chooseVerifyMode(500 * 1024 * 1024)).toBe("head");

    const fullOk = await verifyOnChainFile(
      { sourceSig: "5".repeat(88), chain: "solana", bytes: payload.byteLength, sha256: expected },
      {
        fetchImpl: async () =>
          new Response(payload, {
            status: 200,
            headers: { "x-iq-digest": `sha256=${expected}` },
          }),
      },
    );
    expect(fullOk.mode).toBe("full");
    expect(fullOk.ok).toBe(true);
    expect(fullOk.computedSha256).toBe(expected);

    const fullMismatch = await verifyOnChainFile(
      { sourceSig: "5".repeat(88), chain: "solana", bytes: payload.byteLength, sha256: "0".repeat(64) },
      { fetchImpl: async () => new Response(payload, { status: 200 }) },
    );
    expect(fullMismatch.ok).toBe(false);
    expect(fullMismatch.computedSha256).toBe(expected);

    const hugeBytes = 400 * 1024 * 1024;
    const headOk = await verifyOnChainFile(
      { sourceSig: "5".repeat(88), chain: "solana", bytes: hugeBytes, sha256: expected },
      {
        fetchImpl: async (_url, init) => {
          expect(init?.method).toBe("HEAD");
          return new Response(null, {
            status: 200,
            headers: {
              "content-length": String(hugeBytes),
              "x-iq-digest": `sha256=${expected}`,
            },
          });
        },
      },
    );
    expect(headOk.mode).toBe("head");
    expect(headOk.ok).toBe(true);
    expect(headOk.computedSha256).toBeNull();
    expect(headOk.gatewayDigest).toBe(expected);

    // Parse RFC 9530 Repr-Digest fallback when X-IQ-Digest is absent
    const b64 = Buffer.from(expected, "hex").toString("base64");
    expect(parseGatewayDigest(new Headers({ "repr-digest": `sha-256=:${b64}:` }))).toBe(expected);
    // Reject conflicting X-IQ-Digest vs RFC 9530 Repr-Digest
    expect(
      parseGatewayDigest(
        new Headers({
          "x-iq-digest": `sha256=${"0".repeat(64)}`,
          "repr-digest": `sha-256=:${b64}:`,
        }),
      ),
    ).toBeNull();
  });
});

describe("multi-gateway env config and automatic failover (415, 404, 5xx, network)", () => {
  const sampleSig = "5QB5JBdH5ydaYJZYFx453xgZ8nswq14xgEF1HqG4spyDaJtbusTPjk4HJNSkhEWEo87w6zWWfXFPJ9yXZDF8Ju9H";
  const sampleManifest = "4e5umH7JpNn4SJy5Z1uiQeVJz14BnLAwEagK9maSVCb2GAxbKhag5CFHYqMcXPAfdSjFVWoR2c2FuqSkrjtfMUpy";
  const sampleInfoHash = "b40b2f2ee3ac03e25c6abc174fae945bb70dab31";

  it("supports VITE_IQ_GATEWAY_URL and comma-separated VITE_IQ_GATEWAY_FALLBACKS with default pool safety net", () => {
    expect(resolveGatewayPool({})).toEqual([
      "https://gateway.iqlabs.dev",
      "https://gateway.solanainternet.com",
    ]);

    expect(
      resolveGatewayPool({
        VITE_IQ_GATEWAY_URL: "https://custom.iq.example/",
      }),
    ).toEqual([
      "https://custom.iq.example",
      "https://gateway.iqlabs.dev",
      "https://gateway.solanainternet.com",
    ]);

    expect(
      resolveGatewayPool({
        VITE_IQ_GATEWAY_URL: "https://gateway.solanainternet.com/",
        VITE_IQ_GATEWAY_FALLBACKS: "https://mirror-a.example/, javascript:alert(1), https://gateway.iqlabs.dev",
      }),
    ).toEqual([
      "https://gateway.solanainternet.com",
      "https://mirror-a.example",
      "https://gateway.iqlabs.dev",
    ]);
  });

  it("fails over /media GET and HEAD verification on 415 and 5xx while verifying Repr-Digest identically", async () => {
    const payload = new TextEncoder().encode("iq-multi-gateway-weights-binary");
    const expected = await sha256Hex(payload);
    const b64 = Buffer.from(expected, "hex").toString("base64");
    const gateways = ["https://gateway.iqlabs.dev", "https://gateway.solanainternet.com"];

    // 1. Primary returns 415 on binary /media GET -> fallback serves verified bytes with Repr-Digest.
    const getHits: string[] = [];
    const getRes = await verifyOnChainFile(
      { sourceSig: sampleSig, chain: "solana", bytes: payload.byteLength, sha256: expected },
      {
        gateways,
        fetchImpl: async (input) => {
          const url = String(input);
          getHits.push(url);
          if (url.startsWith("https://gateway.iqlabs.dev/")) {
            return new Response("Unsupported Media Type", { status: 415 });
          }
          return new Response(payload, {
            status: 200,
            headers: { "repr-digest": `sha-256=:${b64}:` },
          });
        },
      },
    );
    expect(getRes.ok).toBe(true);
    expect(getRes.failedOver).toBe(true);
    expect(getRes.gateway).toBe("https://gateway.solanainternet.com");
    expect(getRes.gatewayDigest).toBe(expected);
    expect(getRes.computedSha256).toBe(expected);
    expect(getHits).toHaveLength(2);

    // 2. Primary returns 415 on HEAD -> fallback serves verified HEAD headers.
    const hugeBytes = 400 * 1024 * 1024;
    const headRes = await verifyOnChainFile(
      { sourceSig: sampleSig, chain: "solana", bytes: hugeBytes, sha256: expected },
      {
        gateways,
        fetchImpl: async (input, init) => {
          expect(init?.method).toBe("HEAD");
          if (String(input).startsWith("https://gateway.iqlabs.dev/")) {
            return new Response(null, { status: 415 });
          }
          return new Response(null, {
            status: 200,
            headers: {
              "content-length": String(hugeBytes),
              "repr-digest": `sha-256=:${b64}:`,
            },
          });
        },
      },
    );
    expect(headRes.mode).toBe("head");
    expect(headRes.ok).toBe(true);
    expect(headRes.failedOver).toBe(true);
    expect(headRes.gateway).toBe("https://gateway.solanainternet.com");
    expect(headRes.gatewayDigest).toBe(expected);

    // 3. Primary returns 503 -> fallback serves verified payload.
    const res503 = await verifyOnChainFile(
      { sourceSig: sampleSig, chain: "solana", bytes: payload.byteLength, sha256: expected },
      {
        gateways,
        fetchImpl: async (input) => {
          if (String(input).startsWith("https://gateway.iqlabs.dev/")) {
            return new Response("Service Unavailable", { status: 503 });
          }
          return new Response(payload, {
            status: 200,
            headers: { "x-iq-digest": `sha256=${expected}` },
          });
        },
      },
    );
    expect(res503.ok).toBe(true);
    expect(res503.failedOver).toBe(true);
    expect(res503.gateway).toBe("https://gateway.solanainternet.com");
  });

  it("fails over /media downloads on 415 and verifies SHA-256 on the fallback payload", async () => {
    const payload = new TextEncoder().encode("iq-gguf-blob-payload");
    const expected = await sha256Hex(payload);
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevCreateObjectURL = URL.createObjectURL;
    const prevRevokeObjectURL = URL.revokeObjectURL;

    let clickedDownload = "";
    const fakeAnchor = {
      href: "",
      download: "",
      click() {
        clickedDownload = this.download;
      },
      remove() {},
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: () => fakeAnchor,
        body: { append: () => {} },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { setTimeout: () => 0, open: () => null },
    });
    URL.createObjectURL = () => "blob:iq-face-test";
    URL.revokeObjectURL = () => {};

    try {
      const outcome = await downloadOnChainFile(
        {
          filename: "mini.gguf",
          sourceSig: sampleSig,
          chain: "solana",
          bytes: payload.byteLength,
          sha256: expected,
        },
        {
          gateways: ["https://gateway.iqlabs.dev", "https://gateway.solanainternet.com"],
          fetchImpl: async (input) => {
            if (String(input).startsWith("https://gateway.iqlabs.dev/")) {
              return new Response("Unsupported Media Type", { status: 415 });
            }
            return new Response(payload, {
              status: 200,
              headers: { "x-iq-digest": `sha256=${expected}` },
            });
          },
        },
      );
      expect(outcome.kind).toBe("saved");
      if (outcome.kind === "saved") {
        expect(outcome.verified).toBe(true);
        expect(outcome.sha256).toBe(expected);
        expect(outcome.gateway).toBe("https://gateway.solanainternet.com");
      }
      expect(clickedDownload).toBe("mini.gguf");
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWin });
      URL.createObjectURL = prevCreateObjectURL;
      URL.revokeObjectURL = prevRevokeObjectURL;
    }
  });

  it("fails over /torrent on 404 and degrades gracefully when unavailable on all gateways", async () => {
    const file = {
      chain: "solana" as const,
      manifestSig: sampleManifest,
      infoHash: sampleInfoHash,
    };
    const gateways = ["https://gateway.iqlabs.dev", "https://gateway.solanainternet.com"];

    const resolved = await resolveTorrentUrl(file, {
      gateways,
      fetchImpl: async (input) => {
        if (String(input).startsWith("https://gateway.iqlabs.dev/")) {
          return new Response(null, { status: 404 });
        }
        return new Response(null, { status: 200 });
      },
    });
    expect(resolved).toEqual({
      available: true,
      url: `https://gateway.solanainternet.com/torrent/${sampleManifest}.torrent`,
      gateway: "https://gateway.solanainternet.com",
      failedOver: true,
    });

    const unavailable = await resolveTorrentUrl(file, {
      gateways,
      fetchImpl: async () => new Response(null, { status: 404 }),
    });
    expect(unavailable).toEqual({
      available: false,
      url: null,
      gateway: null,
      failedOver: false,
    });
  });

  it("fails over /table/.../rows on 5xx and network errors across Solana and BSC independently", async () => {
    const solManifest = {
      version: 7,
      name: "Failover-Model-Q4_K_M.gguf",
      bytes: 10_000_000,
      mime: "application/octet-stream",
      sha256: "e".repeat(64),
      sourceSig: sampleSig,
      category: "models",
    };

    const result = await fetchLiveOnChainCatalog({
      gateways: ["https://gateway.iqlabs.dev", "https://gateway.solanainternet.com"],
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.startsWith("https://gateway.iqlabs.dev/") && url.includes(SOLANA_BOARD_PDA)) {
          return new Response("Bad Gateway", { status: 502 });
        }
        if (url.startsWith("https://gateway.iqlabs.dev/") && url.includes("network=bsc")) {
          throw new TypeError("network failure");
        }
        if (url.includes(SOLANA_BOARD_PDA)) {
          return Response.json({
            rows: [
              {
                __txSignature: sampleManifest,
                __blockTime: 1797600000,
                body: Buffer.from(JSON.stringify(solManifest)).toString("base64"),
              },
            ],
          });
        }
        return Response.json({
          rows: [
            {
              __txHash: "0x" + "aa".repeat(32),
              __blockTime: 1797600001,
              name: "Bsc-Model-INT8.onnx",
              bytes: 4_000_000,
              mime: "application/octet-stream",
              sha256: "f".repeat(64),
              sourceTxHash: "0x" + "bb".repeat(32),
              category: "models",
            },
          ],
        });
      },
    });

    expect(result.ok).toBe(true);
    expect(result.failedOver).toBe(true);
    expect(result.gatewayUsed).toBe("https://gateway.solanainternet.com");
    expect(result.solanaRows).toHaveLength(1);
    expect(result.bscRows).toHaveLength(1);
  });
});

describe("wallet discovery, BSC chain switch, manifest builder, and cost estimator", () => {
  it("discovers Solana Wallet Standard and legacy wallets and connects cleanly", async () => {
    const validAddr = "Axo6KLwdT9ecCMMT3DMQTh67xxoiGdpusJwZdVoGJGLW";
    let appReadyFired = false;
    const host = {
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: (event: Event) => {
        if (event.type === "wallet-standard:app-ready") {
          appReadyFired = true;
          const api = (event as CustomEvent<{ register: (...w: unknown[]) => () => void }>).detail;
          api.register({
            name: "Phantom",
            chains: ["solana:mainnet"],
            features: {
              "standard:connect": {
                connect: async () => ({ accounts: [{ address: validAddr, chains: ["solana:mainnet"] }] }),
              },
            },
          });
        }
        return true;
      },
      solflare: {
        isSolflare: true,
        connect: async () => ({ publicKey: { toString: () => validAddr } }),
      },
    };
    const reg = createSolanaWalletRegistry(host);
    const wallets = reg.discover();
    expect(appReadyFired).toBe(true);
    expect(wallets.map((w) => w.name)).toEqual(["Phantom", "Solflare"]);
    const connected = await wallets[0]!.connect();
    expect(connected.address).toBe(validAddr);
    reg.dispose();
  });

  it("discovers EVM wallets and switches/adds BSC chainId 56 on 4902", async () => {
    let chainHex = "0x1";
    let addedChain = false;
    const provider: Eip1193Provider = {
      isMetaMask: true,
      request: async ({ method }) => {
        if (method === "eth_requestAccounts") return ["0x88af59e58C7E5DcbE7cc12972B90cff3fEEF7223"];
        if (method === "eth_chainId") return chainHex;
        if (method === "wallet_switchEthereumChain") {
          throw { code: 4902 };
        }
        if (method === "wallet_addEthereumChain") {
          addedChain = true;
          chainHex = BSC_CHAIN_ID_HEX;
          return null;
        }
        return null;
      },
    };
    expect(await ensureBscChain(provider)).toBe(BSC_CHAIN_ID);
    expect(addedChain).toBe(true);

    const reg = createEvmWalletRegistry({ ethereum: provider });
    const opts = reg.discover();
    expect(opts).toHaveLength(1);
    expect(opts[0]!.name).toBe("MetaMask");
    const connected = await connectEvmWallet(opts[0]!);
    expect(connected.chainId).toBe(56);
    expect(describeWalletError({ code: 4001 })).toContain("rejected");
    reg.dispose();
  });

  it("validates repo names, hashes blobs via Web Crypto, and builds clean v7 manifests", async () => {
    expect(validateRepoPart("valid-org_1", "Owner")).toBeNull();
    expect(validateRepoPart("../bad", "Owner")).not.toBeNull();

    const blob = new Blob(["iq-face-test"]);
    const digest = await hashBlob(blob);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);

    const draft = buildV7ManifestDraft({
      file: { name: "mini.onnx", bytes: blob.size, mime: "application/octet-stream", sha256: digest },
      chain: "bsc",
      repoId: "test-org/mini-model",
      task: "text-to-speech",
      quant: "INT8",
      license: "Apache-2.0",
    });
    expect(draft.version).toBe(7);
    expect(draft.chain).toBe("bsc");
    expect(draft.sha256).toBe(digest);
    expect(draft).not.toHaveProperty("sourceSig");
    expect(draft).not.toHaveProperty("sourceTxHash");
  });

  it("quotes Solana txv1 vs legacy and BSC 0.05 Gwei default with 25/96 MiB warnings", () => {
    expect(BSC_DEFAULT_GAS_PRICE_WEI).toBe(50_000_000n);
    expect(formatGwei(BSC_DEFAULT_GAS_PRICE_WEI)).toBe("0.05 Gwei");
    expect(parseHexQuantity("0x2faf080")).toBe(50_000_000n);
    expect(isFeatureAccountActive({ owner: FEATURE_PROGRAM_ID, data: ["AYCCphoAAAAA", "base64"] })).toBe(true);

    expect(detectFileSpec("Llama-3.2-1B.Q4_K_M.gguf", 750_000_000)).toMatchObject({
      format: "GGUF",
      quant: "Q4_K_M",
    });
    expect(detectPrimaryRepoFormat([{ name: "tokenizer.json" }, { name: "x.Q4_K_M.gguf" }])).toEqual({
      format: "GGUF",
      quant: "Q4_K_M",
    });

    const sixteenMib = 16 * 1024 * 1024;
    const bsc16 = estimateBscIqCost(sixteenMib);
    expect(bsc16.exceedsRecommended).toBe(false);
    expect(bsc16.exceedsGatewayLimit).toBe(false);
    expect(bsc16.estimatedTotalBnb).toBeGreaterThan(0.04);
    expect(bsc16.estimatedTotalBnb).toBeLessThan(0.06);

    const bsc50 = estimateBscIqCost(50 * 1024 * 1024);
    expect(bsc50.exceedsRecommended).toBe(true);
    expect(bsc50.exceedsGatewayLimit).toBe(false);

    const bsc120 = estimateBscIqCost(120 * 1024 * 1024);
    expect(bsc120.exceedsGatewayLimit).toBe(true);

    const solV1 = estimateSolanaIqCost(sixteenMib, { txV1Active: true, includeBurnerSetup: false });
    const solLegacy = estimateSolanaIqCost(sixteenMib, { txV1Active: false, includeBurnerSetup: false });
    expect(solLegacy.chunkCount).toBeGreaterThan(solV1.chunkCount * 3);
    expect(solV1.fundingSol).toBeGreaterThan(solV1.estimatedTotalSol);
  });
});

describe("download, 202 preparing, per-file URL resolution, and BSC regressions", () => {
  const sampleSig = "2nfvsTpVVuvfmi31opsJkBFjAxmfgMkz8FjvdKfztxLtFPHFYXQuQWgMhbwt1LxZD6jW1mZzxTB9zGc8oCSCggQj";
  const sampleSigB = "4pQWuTxC4GfSmiK28hTRfsn4c4dVRJ8NMDCD6Toc7VxPPhmM2So9EAMsdV5yssyycUnkqgb9CMg5r762QsTZiY5Z";
  const sampleManifestA = "2cEuT5DzXqYL1jTeoALkqKjbcqJusSpZCCk2ro9NB7K4DeWrr3qtt7Njv4c3RQx5dYsUcakqTkWPsvRz3rTgKqaN";
  const sampleManifestB = "rnAx29BvWV7RtVtWAhrMPjSMp2qpBWbxZuUXJNyutndq1kA8ygRCPYuoziLaUon6nkuCcPu2xp3X4KLUvTGfupv";
  const sampleInfoHash = "0bbc0aa3c25538acefb3452387c0ec486d609149";
  const sampleBscTx = "0x" + "ab".repeat(32);

  async function withMockBrowserDom<T>(
    run: (actions: string[]) => Promise<T>,
  ): Promise<T> {
    const actions: string[] = [];
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevCreateObjectURL = URL.createObjectURL;
    const prevRevokeObjectURL = URL.revokeObjectURL;

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: () => ({
          href: "",
          download: "",
          click() {
            actions.push(`save ${this.download}`);
          },
          remove() {},
        }),
        body: { append: () => {} },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setTimeout: () => 0,
        open: (url: string) => {
          actions.push(`open ${new URL(url).hostname}`);
          return null;
        },
      },
    });
    URL.createObjectURL = () => "blob:iq-face-regression";
    URL.revokeObjectURL = () => {};

    try {
      return await run(actions);
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWin });
      URL.createObjectURL = prevCreateObjectURL;
      URL.revokeObjectURL = prevRevokeObjectURL;
    }
  }

  it("handles all local-results.json download cases without ever saving unverified or status bytes", async () => {
    const payload = new TextEncoder().encode("iq-face-verified-pocket-tts-meta-fixture-bytes-0123456789");
    const expected = await sha256Hex(payload);
    const smallFile = {
      filename: "pocket-tts-meta.json",
      sourceSig: sampleSig,
      chain: "solana" as const,
      bytes: payload.byteLength,
      sha256: expected,
    };
    const largeBytes = 301 * 1024 * 1024;
    const largeFile = { ...smallFile, filename: "large-shard.onnx", bytes: largeBytes };
    const gateways = ["https://first.example", "https://second.example"];

    for (const kind of [
      "415 fallback",
      "202 preparing",
      "200 wrong bytes",
      "200 short",
      "stream interrupted",
      "200 conflicting digest",
    ] as const) {
      await withMockBrowserDom(async (actions) => {
        const reqs: string[] = [];
        const sleeps: number[] = [];
        const outcome = await downloadOnChainFile(smallFile, {
          gateways,
          sleepImpl: async (ms) => {
            sleeps.push(ms);
          },
          fetchImpl: async (input, init) => {
            const host = new URL(String(input)).hostname;
            reqs.push(`${init?.method || "GET"} ${host}`);
            if (host === "second.example") {
              return new Response(payload, {
                status: 200,
                headers: {
                  "content-length": String(payload.byteLength),
                  "x-iq-digest": `sha256=${expected}`,
                },
              });
            }
            if (kind === "415 fallback") return new Response(null, { status: 415 });
            if (kind === "202 preparing") {
              return new Response('{"status":"preparing"}', {
                status: 202,
                headers: { "Retry-After": "5", "content-type": "application/json" },
              });
            }
            if (kind === "200 wrong bytes") {
              return new Response(new Uint8Array(payload.byteLength), { status: 200 });
            }
            if (kind === "200 short") {
              return new Response(payload.slice(0, 12), { status: 200 });
            }
            if (kind === "200 conflicting digest") {
              const b64 = Buffer.from(expected, "hex").toString("base64");
              return new Response(payload, {
                status: 200,
                headers: {
                  "x-iq-digest": `sha256=${"0".repeat(64)}`,
                  "repr-digest": `sha-256=:${b64}:`,
                },
              });
            }
            return new Response(
              new ReadableStream({
                start(controller) {
                  controller.error(new Error("interrupted"));
                },
              }),
              { status: 200 },
            );
          },
        });

        expect(reqs).toEqual(["GET first.example", "GET second.example"]);
        expect(sleeps).toEqual([]);
        expect(actions).toEqual(["save pocket-tts-meta.json"]);
        expect(outcome).toMatchObject({
          kind: "saved",
          verified: true,
          sha256: expected,
          gateway: "https://second.example",
        });
      });
    }

    // Large (>256 MiB) all unavailable -> must throw and never call window.open
    await withMockBrowserDom(async (actions) => {
      const reqs: string[] = [];
      await expect(
        downloadOnChainFile(largeFile, {
          gateways,
          fetchImpl: async (input, init) => {
            reqs.push(`${init?.method || "GET"} ${new URL(String(input)).hostname}`);
            return new Response(null, { status: 503 });
          },
        }),
      ).rejects.toThrow(/HTTP 503/);
      expect(reqs).toEqual(["HEAD first.example", "HEAD second.example"]);
      expect(actions).toEqual([]);
    });

    // Large (>256 MiB) preparing on host 1, wrong length on host 2 -> honors bounded Retry-After, never opens
    await withMockBrowserDom(async (actions) => {
      const reqs: string[] = [];
      const sleeps: number[] = [];
      await expect(
        downloadOnChainFile(largeFile, {
          gateways,
          sleepImpl: async (ms) => {
            sleeps.push(ms);
          },
          fetchImpl: async (input, init) => {
            const host = new URL(String(input)).hostname;
            reqs.push(`${init?.method || "GET"} ${host}`);
            if (host === "second.example") {
              return new Response(null, {
                status: 200,
                headers: { "content-length": String(payload.byteLength) },
              });
            }
            return new Response('{"status":"preparing"}', {
              status: 202,
              headers: { "Retry-After": "5", "content-type": "application/json" },
            });
          },
        }),
      ).rejects.toThrow(/HTTP 202/);
      expect(reqs).toEqual([
        "HEAD first.example",
        "HEAD second.example",
        "HEAD first.example",
        "HEAD first.example",
      ]);
      expect(sleeps).toEqual([5000, 5000]);
      expect(actions).toEqual([]);
    });

    // Large (>256 MiB) preparing on host 1, valid matching HEAD on host 2 -> opens host 2 with zero sleep
    await withMockBrowserDom(async (actions) => {
      const sleeps: number[] = [];
      const outcome = await downloadOnChainFile(largeFile, {
        gateways,
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
        fetchImpl: async (input) => {
          const host = new URL(String(input)).hostname;
          if (host === "first.example") {
            return new Response('{"status":"preparing"}', {
              status: 202,
              headers: { "Retry-After": "5" },
            });
          }
          return new Response(null, {
            status: 200,
            headers: { "content-length": String(largeBytes) },
          });
        },
      });
      expect(sleeps).toEqual([]);
      expect(actions).toEqual(["open second.example"]);
      expect(outcome).toMatchObject({ kind: "opened", gateway: "https://second.example" });
    });
  });

  it("honors Retry-After within bounded wait when 202 becomes ready, rejects unbounded waits, and preserves cancellation", async () => {
    const payload = new TextEncoder().encode("iq-cold-202-to-200-ready-weights");
    const expected = await sha256Hex(payload);
    const file = {
      filename: "cold.onnx",
      sourceSig: sampleSig,
      chain: "solana" as const,
      bytes: payload.byteLength,
      sha256: expected,
    };

    expect(parseRetryAfterMs("5", 1_000)).toBe(5_000);
    expect(parseRetryAfterMs(new Date(11_000).toUTCString(), 5_000)).toBe(6_000);
    expect(inspectGatewayDigest(new Headers())).toEqual({ status: "none" });
    expect(inspectGatewayDigest(new Headers({ "x-iq-digest": "sha256=not-hex" })).status).toBe("invalid");

    // Duplicate/conflicting/malformed sha-256 entries in Repr-Digest / Content-Digest
    const goodB64 = Buffer.from(expected, "hex").toString("base64");
    const badB64 = Buffer.from("0".repeat(64), "hex").toString("base64");
    expect(
      inspectGatewayDigest(new Headers({ "repr-digest": `sha-512=:AAAA:, sha-256=:${goodB64}:` })),
    ).toEqual({ status: "ok", sha256: expected });
    expect(
      inspectGatewayDigest(new Headers({ "repr-digest": `sha-256=:${goodB64}:, sha-256=:${goodB64}:` })),
    ).toEqual({ status: "ok", sha256: expected });
    expect(
      inspectGatewayDigest(new Headers({ "repr-digest": `sha-256=:${goodB64}:, sha-256=:${badB64}:` })).status,
    ).toBe("invalid");
    expect(
      inspectGatewayDigest(new Headers({ "content-digest": `sha-256=:${goodB64}:, sha-256=not-base64` })).status,
    ).toBe("invalid");

    // Reject zero/negative byte lengths upfront without fetching or saving
    await withMockBrowserDom(async (actions) => {
      let fetched = 0;
      await expect(
        downloadOnChainFile(
          { ...file, bytes: 0 },
          {
            gateways: ["https://first.example"],
            fetchImpl: async () => {
              fetched += 1;
              return new Response(payload, { status: 200 });
            },
          },
        ),
      ).rejects.toThrow(/valid byte length/);
      expect(fetched).toBe(0);
      expect(actions).toEqual([]);
    });

    // Host 1 returns 202 (Retry-After: 3), Host 2 returns 400 (non-failover) -> must still retry Host 1
    await withMockBrowserDom(async (actions) => {
      let firstHits = 0;
      const sleeps: number[] = [];
      const outcome = await downloadOnChainFile(file, {
        gateways: ["https://first.example", "https://second.example"],
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
        fetchImpl: async (input) => {
          const host = new URL(String(input)).hostname;
          if (host === "second.example") return new Response("Bad Request", { status: 400 });
          firstHits += 1;
          if (firstHits === 1) {
            return new Response('{"status":"preparing"}', {
              status: 202,
              headers: { "Retry-After": "3" },
            });
          }
          return new Response(payload, {
            status: 200,
            headers: { "content-length": String(payload.byteLength) },
          });
        },
      });
      expect(sleeps).toEqual([3_000]);
      expect(actions).toEqual(["save cold.onnx"]);
      expect(outcome).toMatchObject({ kind: "saved", verified: true, gateway: "https://first.example" });
    });

    // 405 Method Not Allowed on HEAD fails over cleanly to fallback gateway
    const head405 = await resolveMediaUrl(file, {
      gateways: ["https://first.example", "https://second.example"],
      fetchImpl: async (input) => {
        if (new URL(String(input)).hostname === "first.example") {
          return new Response(null, { status: 405 });
        }
        return new Response(null, {
          status: 200,
          headers: { "content-length": String(file.bytes) },
        });
      },
    });
    expect(head405.available).toBe(true);
    expect(head405.failedOver).toBe(true);
    expect(head405.gateway).toBe("https://second.example");

    // Host 1 returns 202 (Retry-After: 3), Host 2 returns 503, Host 1 returns 200 after wait
    await withMockBrowserDom(async (actions) => {
      let firstHits = 0;
      const sleeps: number[] = [];
      const outcome = await downloadOnChainFile(file, {
        gateways: ["https://first.example", "https://second.example"],
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
        fetchImpl: async (input) => {
          const host = new URL(String(input)).hostname;
          if (host === "second.example") return new Response(null, { status: 503 });
          firstHits += 1;
          if (firstHits === 1) {
            return new Response('{"status":"preparing"}', {
              status: 202,
              headers: { "Retry-After": "3" },
            });
          }
          return new Response(payload, {
            status: 200,
            headers: { "content-length": String(payload.byteLength) },
          });
        },
      });
      expect(sleeps).toEqual([3_000]);
      expect(actions).toEqual(["save cold.onnx"]);
      expect(outcome).toMatchObject({ kind: "saved", verified: true, gateway: "https://first.example" });
    });

    // Retry-After exceeding MAX_PREPARE_WAIT_MS does not sleep unboundedly and does not save
    await withMockBrowserDom(async (actions) => {
      const sleeps: number[] = [];
      await expect(
        downloadOnChainFile(file, {
          gateways: ["https://first.example"],
          sleepImpl: async (ms) => {
            sleeps.push(ms);
          },
          fetchImpl: async () =>
            new Response('{"status":"preparing"}', {
              status: 202,
              headers: { "Retry-After": "60" },
            }),
        }),
      ).rejects.toThrow(/HTTP 202/);
      expect(sleeps).toEqual([]);
      expect(actions).toEqual([]);
    });

    // AbortSignal cancels cleanly during Retry-After wait
    await withMockBrowserDom(async (actions) => {
      const controller = new AbortController();
      const promise = downloadOnChainFile(file, {
        gateways: ["https://first.example"],
        signal: controller.signal,
        fetchImpl: async () =>
          new Response('{"status":"preparing"}', {
            status: 202,
            headers: { "Retry-After": "5" },
          }),
      });
      await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
      controller.abort(new DOMException("User cancelled", "AbortError"));
      await expect(promise).rejects.toThrow(/User cancelled/);
      expect(actions).toEqual([]);
    });

    // verifyOnChainFile also refuses to accept 202 as ready and fails over to ready host
    const verifyRes = await verifyOnChainFile(file, {
      gateways: ["https://first.example", "https://second.example"],
      fetchImpl: async (input) => {
        if (new URL(String(input)).hostname === "first.example") {
          return new Response('{"status":"preparing"}', { status: 202, headers: { "Retry-After": "5" } });
        }
        return new Response(payload, { status: 200 });
      },
    });
    expect(verifyRes.ok).toBe(true);
    expect(verifyRes.failedOver).toBe(true);
    expect(verifyRes.gateway).toBe("https://second.example");
  });

  it("resolves media and torrent URLs per individual file and supports BSC asset failover", async () => {
    const gateways = ["https://gateway.iqlabs.dev", "https://gateway.solanainternet.com"];
    const fileA = {
      sourceSig: sampleSig,
      manifestSig: sampleManifestA,
      infoHash: sampleInfoHash,
      chain: "solana" as const,
      bytes: 124_440,
      sha256: "d2aa00a4cdfcabc1a3304b2a4c9dae00747edf77dca953f4288b71dd492d1729",
    };
    const fileB = {
      sourceSig: sampleSigB,
      manifestSig: sampleManifestB,
      infoHash: "fa7a27ea140dd0dce81932db62eb017f8f44cda2",
      chain: "solana" as const,
      bytes: 76_341_079,
      sha256: "f9bd8106b79a0192c1c43399ab938fb24900a95c1c599870d75a884e99000116",
    };

    // Host 1 serves fileA media & torrent, but returns 415/404 for fileB -> fileB must resolve independently on Host 2
    const perFileFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://gateway.iqlabs.dev/")) {
        if (url.includes(sampleSig)) {
          return new Response(null, { status: 200, headers: { "content-length": String(fileA.bytes) } });
        }
        if (url.includes(sampleManifestA)) {
          return new Response(null, { status: 200, headers: { "content-type": "application/x-bittorrent", "content-length": "512" } });
        }
        if (url.includes(sampleSigB)) return new Response(null, { status: 415 });
        return new Response(null, { status: 404 });
      }
      if (url.includes(sampleSigB)) {
        return new Response(null, { status: 200, headers: { "content-length": String(fileB.bytes) } });
      }
      if (url.includes(sampleManifestB)) {
        return new Response(null, { status: 200, headers: { "content-type": "application/x-bittorrent", "content-length": "1024" } });
      }
      return new Response(null, { status: 404 });
    };

    const mediaA = await resolveMediaUrl(fileA, { gateways, fetchImpl: perFileFetch });
    const mediaB = await resolveMediaUrl(fileB, { gateways, fetchImpl: perFileFetch });
    expect(mediaA.available).toBe(true);
    expect(mediaA.gateway).toBe("https://gateway.iqlabs.dev");
    expect(mediaB.available).toBe(true);
    expect(mediaB.gateway).toBe("https://gateway.solanainternet.com");
    expect(mediaB.failedOver).toBe(true);

    const torA = await resolveTorrentUrl(fileA, { gateways, fetchImpl: perFileFetch });
    const torB = await resolveTorrentUrl(fileB, { gateways, fetchImpl: perFileFetch });
    expect(torA.gateway).toBe("https://gateway.iqlabs.dev");
    expect(torB.gateway).toBe("https://gateway.solanainternet.com");
    expect(torB.failedOver).toBe(true);

    // Reject HTML 200 fallback on /torrent/
    const htmlTor = await resolveTorrentUrl(fileA, {
      gateways: ["https://first.example"],
      fetchImpl: async () => new Response(null, { status: 200, headers: { "content-type": "text/html" } }),
    });
    expect(htmlTor.available).toBe(false);

    // BSC asset download & verification failover with ?network=bsc
    const bscPayload = new TextEncoder().encode("iq-bsc-verified-model-bytes");
    const bscSha = await sha256Hex(bscPayload);
    const bscFile = {
      filename: "bsc-mini.onnx",
      sourceSig: sampleBscTx,
      chain: "bsc" as const,
      bytes: bscPayload.byteLength,
      sha256: bscSha,
    };
    const bscUrls: string[] = [];
    const bscFetch: typeof fetch = async (input) => {
      const url = String(input);
      bscUrls.push(url);
      if (url.startsWith("https://gateway.iqlabs.dev/")) {
        return new Response(null, { status: 415 });
      }
      return new Response(bscPayload, {
        status: 200,
        headers: {
          "content-length": String(bscPayload.byteLength),
          "x-iq-digest": `sha256=${bscSha}`,
        },
      });
    };

    const bscVerify = await verifyOnChainFile(bscFile, { gateways, fetchImpl: bscFetch });
    expect(bscVerify.ok).toBe(true);
    expect(bscVerify.failedOver).toBe(true);
    expect(bscVerify.url).toBe(`https://gateway.solanainternet.com/media/${sampleBscTx}?network=bsc`);
    expect(bscUrls).toEqual([
      `https://gateway.iqlabs.dev/media/${sampleBscTx}?network=bsc`,
      `https://gateway.solanainternet.com/media/${sampleBscTx}?network=bsc`,
    ]);

    await withMockBrowserDom(async (actions) => {
      const bscDownload = await downloadOnChainFile(bscFile, { gateways, fetchImpl: bscFetch });
      expect(bscDownload).toMatchObject({
        kind: "saved",
        verified: true,
        sha256: bscSha,
        gateway: "https://gateway.solanainternet.com",
      });
      expect(actions).toEqual(["save bsc-mini.onnx"]);
    });
  });
});
