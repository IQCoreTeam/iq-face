import { describe, expect, it } from "vitest";
import { VERIFIED_MODEL_REPOS } from "../src/data/verified-catalog.ts";
import {
  buildPreviewManifestJson,
  detectFileSpec,
  detectPrimaryRepoFormat,
  estimateBscIqCost,
  estimateSolanaIqCost,
} from "../src/lib/cost-estimator.ts";
import { countActiveFilters, DEFAULT_FILTERS, filterAndSortRepos } from "../src/lib/filters.ts";
import { parseBscGatewayRows, parseSolanaGatewayRows } from "../src/lib/gateway.ts";
import { buildGroupedModelCatalog, inferCommunityGroupKey, isAiModelRow } from "../src/lib/grouping.ts";
import {
  buildExplorerTxUrl,
  buildForeverMagnetUrl,
  buildGatewayMediaUrl,
  buildGatewayTableUrl,
  buildGatewayViewUrl,
  buildTorrentWebSeedUrl,
  buildWebSeedMagnetUri,
  buildWeightsRunUrl,
  formatBytes,
  shortHash,
  SOLANA_BOARD_PDA,
} from "../src/lib/links.ts";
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
  });
});

describe("task, format, quantization, chain, and search filtering", () => {
  it("filters by task, format, quant, search query, and parameter ceiling", () => {
    const repos = buildGroupedModelCatalog([]);

    const ttsRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, task: "text-to-speech" });
    expect(ttsRepos.map((r) => r.name)).toEqual(
      expect.arrayContaining(["Pocket-TTS-100M", "Kokoro-82M-v1.0", "KittenTTS-Nano-0.8"]),
    );

    const ggufRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, format: "GGUF" });
    expect(ggufRepos.every((r) => r.format === "GGUF")).toBe(true);
    expect(ggufRepos.length).toBe(3);

    const q4kmRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, quant: "Q4_K_M" });
    expect(q4kmRepos.length).toBe(3);

    const searchVision = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, query: "siglip2" });
    expect(searchVision.map((r) => r.repoId)).toEqual(["LiquidAI/LFM2-VL-450M"]);

    const smallRepos = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, maxParamsMillions: 50 });
    expect(smallRepos.every((r) => r.paramCountMillions <= 50)).toBe(true);
    expect(smallRepos.length).toBeGreaterThanOrEqual(3);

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
    const largest = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "largest" });
    expect(largest[0]!.repoId).toBe("huihui-ai/Huihui-Qwen3.5-2B-abliterated");

    const smallest = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "smallest" });
    expect(smallest[0]!.repoId).toBe("xinntao/Real-ESRGAN-x4");

    const mostFiles = filterAndSortRepos(repos, { ...DEFAULT_FILTERS, sort: "files" });
    expect(mostFiles[0]!.repoId).toBe("LiquidAI/LFM2-VL-450M");
  });
});

describe("gateway, Solscan, BscScan, WebSeed, and weights.sol link builders", () => {
  const sampleSig = "5QB5JBdH5ydaYJZYFx453xgZ8nswq14xgEF1HqG4spyDaJtbusTPjk4HJNSkhEWEo87w6zWWfXFPJ9yXZDF8Ju9H";
  const sampleManifest = "4e5umH7JpNn4SJy5Z1uiQeVJz14BnLAwEagK9maSVCb2GAxbKhag5CFHYqMcXPAfdSjFVWoR2c2FuqSkrjtfMUpy";
  const sampleBscTx = "0x" + "ef".repeat(32);

  it("builds valid Solana and BSC gateway media, view, and table URLs", () => {
    expect(buildGatewayMediaUrl(sampleSig, "solana")).toBe(
      `https://gateway.solanainternet.com/media/${sampleSig}`,
    );
    expect(buildGatewayMediaUrl(sampleBscTx, "bsc")).toBe(
      `https://gateway.solanainternet.com/media/${sampleBscTx}?network=bsc`,
    );
    expect(buildGatewayViewUrl(sampleManifest, "solana")).toBe(
      `https://gateway.solanainternet.com/view/${sampleManifest}`,
    );
    expect(buildGatewayTableUrl("solana")).toBe(
      `https://gateway.solanainternet.com/table/${SOLANA_BOARD_PDA}/rows?limit=100`,
    );
    expect(buildGatewayTableUrl("bsc")).toContain("network=bsc");
  });

  it("builds Solscan, BscScan, Forever Magnet, .torrent WebSeed, and magnet URLs", () => {
    expect(buildExplorerTxUrl(sampleSig, "solana")).toBe(`https://solscan.io/tx/${sampleSig}`);
    expect(buildExplorerTxUrl(sampleBscTx, "bsc")).toBe(`https://bscscan.com/tx/${sampleBscTx}`);
    expect(buildTorrentWebSeedUrl(sampleManifest)).toBe(
      `https://gateway.solanainternet.com/torrent/${sampleManifest}.torrent`,
    );
    expect(buildForeverMagnetUrl(sampleManifest)).toBe(
      `https://forevermagnet.sol.site/?id=${sampleManifest}`,
    );

    const qwenRepo = VERIFIED_MODEL_REPOS.find(
      (r) => r.repoId === "huihui-ai/Huihui-Qwen3.5-2B-abliterated",
    )!;
    const magnet = buildWebSeedMagnetUri(qwenRepo.files[0]!);
    expect(magnet).not.toBeNull();
    expect(magnet).toContain("magnet:?xt=urn:btih:b40b2f2ee3ac03e25c6abc174fae945bb70dab31");
    expect(magnet).toContain("ws=https%3A%2F%2Fgateway.solanainternet.com%2Fmedia%2F");
    expect(magnet).toContain("xs=https%3A%2F%2Fgateway.solanainternet.com%2Ftorrent%2F");

    const pocketRepo = VERIFIED_MODEL_REPOS.find(
      (r) => r.repoId === "kyutai/Pocket-TTS-100M",
    )!;
    const companionWithoutInfoHash = pocketRepo.files.find((f) => !f.infoHash)!;
    expect(companionWithoutInfoHash).toBeDefined();
    expect(buildWebSeedMagnetUri(companionWithoutInfoHash)).toBeNull();

    expect(buildWeightsRunUrl(qwenRepo)).toBe(`https://weights.sol.site/?sig=${sampleSig}`);
    expect(formatBytes(1_270_809_024)).toBe("1.18 GiB");
    expect(shortHash(sampleSig, 7, 0)).toBe("5QB5JBd");
    expect(shortHash(sampleSig, 6, 4)).toBe("5QB5JB...Ju9H");
  });
});

describe("upload format auto-detection and Solana/BSC cost estimator", () => {
  it("auto-detects GGUF, ONNX, Safetensors, and quantization tags", () => {
    expect(detectFileSpec("Llama-3.2-1B.Q4_K_M.gguf", 750_000_000)).toMatchObject({
      format: "GGUF",
      quant: "Q4_K_M",
    });
    expect(detectFileSpec("model-decoder-int8.onnx", 50_000_000)).toMatchObject({
      format: "ONNX",
      quant: "INT8",
    });
    expect(detectFileSpec("weights-fp16.safetensors", 100_000_000)).toMatchObject({
      format: "Safetensors",
      quant: "FP16",
    });
    expect(detectPrimaryRepoFormat([{ name: "tokenizer.json" }, { name: "x.Q4_K_M.gguf" }])).toEqual({
      format: "GGUF",
      quant: "Q4_K_M",
    });
  });

  it("estimates Solana IQ txv1 TPU blast and BSC IQ calldata costs accurately", () => {
    const fiftyMib = 50 * 1024 * 1024;
    const solWithoutRent = estimateSolanaIqCost(fiftyMib, { includeBurnerSetup: false, fileCount: 1 });
    const solWithRent = estimateSolanaIqCost(fiftyMib, { includeBurnerSetup: true, fileCount: 1 });

    expect(solWithoutRent.chunkCount).toBeGreaterThan(19_000);
    expect(solWithoutRent.tpuBlastBatches).toBe(Math.ceil(solWithoutRent.chunkCount / 50));
    expect(solWithRent.estimatedTotalSol).toBeGreaterThan(solWithoutRent.estimatedTotalSol);
    expect(solWithoutRent.estimatedTotalSol).toBeGreaterThan(0.1);

    const bsc = estimateBscIqCost(fiftyMib, { fileCount: 1 });
    expect(bsc.chunkCount).toBeGreaterThan(80_000);
    expect(bsc.batchCount).toBeGreaterThan(800);
    expect(bsc.protocolFeeBnb).toBeCloseTo(0.002, 5);
    expect(bsc.recommendedFundingBnb).toBeGreaterThan(bsc.protocolFeeBnb + bsc.estimatedGasFeeBnb);

    const preview = JSON.parse(
      buildPreviewManifestJson({
        repoId: "test-org/mini-model",
        filename: "mini.onnx",
        bytes: 1024,
        chain: "bsc",
        task: "text-to-speech",
        quant: "INT8",
        summary: "Test",
      }),
    ) as Record<string, unknown>;
    expect(preview.version).toBe(7);
    expect(preview.chain).toBe("bsc");
    expect(preview.kind).toBe("forever-magnet");
    expect(preview.repo).toBe("test-org/mini-model");
  });
});
