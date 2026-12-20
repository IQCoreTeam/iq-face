import { deriveRuntimeApps, TASK_METADATA, VERIFIED_MODEL_REPOS } from "../data/verified-catalog.ts";
import type {
  ModelFileEntry,
  ModelFormat,
  ModelRepo,
  QuantTag,
  RawBoardArchiveRow,
  TaskId,
} from "../types.ts";

const MODEL_FILE_EXT_RE = /\.(gguf|onnx|onnx_data|safetensors|pt|pth|bin)$/i;

interface KnownGroupRule {
  readonly repoId: string;
  readonly match: (filename: string) => boolean;
  readonly inferRole: (filename: string) => string;
}

const KNOWN_GROUP_RULES: readonly KnownGroupRule[] = [
  {
    repoId: "kyutai/Pocket-TTS-100M",
    match: (name) => /^pocket[-_]?tts/i.test(name),
    inferRole: (name) => {
      if (/mimi[-_]?decoder/i.test(name)) return "Mimi Decoder";
      if (/mimi[-_]?encoder/i.test(name)) return "Mimi Encoder";
      if (/lm[-_]?main/i.test(name)) return "Flow-LM Main";
      if (/flow/i.test(name)) return "Flow Head";
      if (/cond/i.test(name)) return "Text Conditioner";
      return "Model Shard";
    },
  },
  {
    repoId: "LiquidAI/LFM2-VL-450M",
    match: (name) => /^lfm2[-_]?vl/i.test(name),
    inferRole: (name) => {
      if (/vision[-_]?encoder/i.test(name)) return "Vision Encoder";
      if (/decoder/i.test(name)) return "Decoder Weights";
      if (/embed/i.test(name)) return "Token Embeddings";
      return "VLM Component";
    },
  },
  {
    repoId: "UsefulSensors/Moonshine-Tiny",
    match: (name) => /^moonshine[-_]?tiny/i.test(name),
    inferRole: (name) => {
      if (/encoder/i.test(name)) return "Audio Encoder";
      if (/decoder/i.test(name)) return "KV-Cache Decoder";
      if (/vocab/i.test(name)) return "Tokenizer Vocab";
      return "ASR Component";
    },
  },
  {
    repoId: "IDKiro/SDXS-512-DreamShaper",
    match: (name) => /^sdxs[-_]?/i.test(name),
    inferRole: (name) => {
      if (/unet/i.test(name)) return "UNet (INT8)";
      if (/text[-_]?encoder/i.test(name)) return "CLIP Text Encoder";
      if (/autoencoderkl|full.*vae/i.test(name)) return "Full AutoencoderKL VAE";
      if (/vae/i.test(name)) return "VAE Decoder";
      return "Diffusion Component";
    },
  },
  {
    repoId: "facebook/MusicGen-Small-300M",
    match: (name) => /^musicgen[-_]?small/i.test(name),
    inferRole: (name) => {
      if (/decoder/i.test(name)) return "MusicGen Decoder (Q4)";
      if (/text[-_]?encoder/i.test(name)) return "T5 Text Encoder";
      if (/encodec/i.test(name)) return "EnCodec 32 kHz Decoder";
      return "Audio Component";
    },
  },
  {
    repoId: "huihui-ai/Huihui-Qwen3.5-2B-abliterated",
    match: (name) => /qwen3\.5[-_]?2b/i.test(name),
    inferRole: () => "GGUF weights",
  },
  {
    repoId: "huihui-ai/Huihui-Qwen3.5-0.8B-abliterated",
    match: (name) => /qwen3\.5[-_]?0\.8b/i.test(name),
    inferRole: () => "GGUF weights",
  },
  {
    repoId: "LiquidAI/LFM2-350M",
    match: (name) => /^lfm2[-_]?350m/i.test(name),
    inferRole: () => "GGUF weights",
  },
  {
    repoId: "xinntao/Real-ESRGAN-x4",
    match: (name) => /^real[-_]?esrgan/i.test(name),
    inferRole: () => "Upscaler ONNX",
  },
  {
    repoId: "hexgrad/Kokoro-82M-v1.0",
    match: (name) => /^kokoro[-_]?82m/i.test(name),
    inferRole: () => "TTS Model (Q8)",
  },
  {
    repoId: "KittenML/KittenTTS-Nano-0.8",
    match: (name) => /^kittentts/i.test(name),
    inferRole: () => "TTS Model (INT8)",
  },
];

export function isAiModelRow(row: Pick<RawBoardArchiveRow, "name" | "category">): boolean {
  if (row.category && row.category.toLowerCase() === "models") return true;
  return MODEL_FILE_EXT_RE.test(row.name.trim());
}

export function inferFormatFromFilename(filename: string): ModelFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".gguf")) return "GGUF";
  if (lower.endsWith(".safetensors")) return "Safetensors";
  return "ONNX";
}

export function inferQuantFromFilename(filename: string): QuantTag {
  if (/q4_k_m/i.test(filename)) return "Q4_K_M";
  if (/int8/i.test(filename)) return "INT8";
  if (/(?:^|[-_.])q8(?:[-_.]|$)/i.test(filename)) return "Q8";
  if (/fp16|f16/i.test(filename)) return "FP16";
  if (/(?:^|[-_.])q4(?:[-_.]|$)/i.test(filename)) return "Q4";
  return filename.toLowerCase().endsWith(".gguf") ? "Q4_K_M" : "INT8";
}

export function inferTaskFromMetadata(filename: string, summary = ""): TaskId {
  const text = `${filename} ${summary}`.toLowerCase();
  if (/musicgen|music|audio generation/.test(text)) return "text-to-music";
  if (/moonshine|whisper|speech[- ]to[- ]text|asr|transcri/.test(text)) return "speech-to-text";
  if (/tts|kokoro|kitten|pocket[- ]tts|voice clon|speech synth/.test(text)) return "text-to-speech";
  if (/esrgan|upscal|super[- ]resolution/.test(text)) return "image-upscaling";
  if (/sdxs|sd[- ]?turbo|flux|diffusion|unet|vae|text[- ]to[- ]image/.test(text)) return "text-to-image";
  if (/vl|vision|siglip|llava|multimodal|camera/.test(text)) return "vision";
  return "text-generation";
}

export function inferCommunityGroupKey(filename: string): { org: string; repoName: string; role: string } {
  const stem = filename
    .replace(/\.(gguf|onnx_data|onnx|safetensors|bin|json)$/i, "")
    .replace(/[-_.](Q[2-8]_[A-Z0-9_]+|Q[48]|INT8|FP16|BF16)$/i, "");

  const roleMatch = stem.match(
    /^(.+?)[-_](LM[-_]?Main|Mimi[-_]?Encoder|Mimi[-_]?Decoder|Vision[-_]?Encoder|Text[-_]?Encoder|Encoder|Decoder|UNet|VAE|Tokenizer)$/i,
  );
  if (roleMatch) {
    return {
      org: "community",
      repoName: roleMatch[1]!.replace(/[-_]+$/, ""),
      role: roleMatch[2]!.replace(/[-_]+/g, " "),
    };
  }
  return {
    org: "community",
    repoName: stem || filename,
    role: inferFormatFromFilename(filename) === "GGUF" ? "GGUF weights" : "Model weights",
  };
}

function estimateParamsMillions(filename: string, totalBytes: number): { millions: number; label: string } {
  const bMatch = /(\d+(?:\.\d+)?)\s*b(?:\b|[-_.])/i.exec(filename);
  if (bMatch) {
    const billions = Number(bMatch[1]);
    if (Number.isFinite(billions) && billions > 0) {
      return { millions: Math.round(billions * 1000), label: `${bMatch[1]}B` };
    }
  }
  const mMatch = /(\d+(?:\.\d+)?)\s*m(?:\b|[-_.])/i.exec(filename);
  if (mMatch) {
    const millions = Math.round(Number(mMatch[1]));
    if (Number.isFinite(millions) && millions > 0) {
      return { millions, label: `${millions}M` };
    }
  }
  const approxMillions = Math.max(10, Math.round(totalBytes / (1024 * 1024 * 0.65)));
  if (approxMillions >= 1000) {
    return { millions: approxMillions, label: `${(approxMillions / 1000).toFixed(1)}B` };
  }
  return { millions: approxMillions, label: `${approxMillions}M` };
}

/**
 * Deduplicate live board rows by chain + SHA-256 (keeping newest blockTime),
 * merge them into the curated verified repositories, and group any newly
 * discovered on-chain community models into multi-file Hugging Face repos.
 */
export function buildGroupedModelCatalog(
  liveRows: readonly RawBoardArchiveRow[],
  verifiedBase: readonly ModelRepo[] = VERIFIED_MODEL_REPOS,
): ModelRepo[] {
  const dedupedLive = new Map<string, RawBoardArchiveRow>();
  for (const row of liveRows) {
    if (!isAiModelRow(row)) continue;
    const key = row.sha256 ? `${row.chain}:${row.sha256.toLowerCase()}` : `${row.chain}:${row.manifestSig}`;
    const existing = dedupedLive.get(key);
    if (!existing) {
      dedupedLive.set(key, row);
      continue;
    }
    if ((row.blockTime ?? 0) > (existing.blockTime ?? 0)) {
      dedupedLive.set(key, row);
    }
  }

  const repoMap = new Map<string, ModelRepo>();
  const shaToRepo = new Map<string, string>();

  for (const repo of verifiedBase) {
    repoMap.set(repo.repoId, {
      ...repo,
      files: repo.files.map((f) => ({ ...f })),
    });
    for (const file of repo.files) {
      if (file.sha256) {
        shaToRepo.set(`${file.chain}:${file.sha256.toLowerCase()}`, repo.repoId);
      }
    }
  }

  const unmatchedCommunity = new Map<string, RawBoardArchiveRow[]>();

  for (const row of dedupedLive.values()) {
    const shaKey = row.sha256 ? `${row.chain}:${row.sha256.toLowerCase()}` : "";
    let targetRepoId = shaKey ? shaToRepo.get(shaKey) : undefined;
    let inferredRole: string | undefined;

    if (!targetRepoId && row.chain === "solana") {
      const rule = KNOWN_GROUP_RULES.find((item) => item.match(row.name));
      if (rule && repoMap.has(rule.repoId)) {
        targetRepoId = rule.repoId;
        inferredRole = rule.inferRole(row.name);
      }
    }

    if (targetRepoId) {
      const repo = repoMap.get(targetRepoId)!;
      const files = [...repo.files];
      const existingIndex = files.findIndex(
        (f) =>
          (row.sha256 && f.sha256.toLowerCase() === row.sha256.toLowerCase()) ||
          f.filename.toLowerCase() === row.name.toLowerCase(),
      );
      if (existingIndex >= 0) {
        const current = files[existingIndex]!;
        files[existingIndex] = {
          ...current,
          sourceSig: row.sourceSig || current.sourceSig,
          manifestSig: row.manifestSig || current.manifestSig,
          infoHash: row.infoHash || current.infoHash,
          blockTime: row.blockTime ?? current.blockTime,
          signer: row.signer || current.signer,
          hasTorrentSeed: row.hasPieces || current.hasTorrentSeed,
          fromLiveBoard: true,
        };
      } else {
        files.push({
          id: `live-${row.manifestSig.slice(0, 12)}`,
          filename: row.name,
          role: inferredRole ?? "Model Shard",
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
        });
      }
      const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
      const times = files.map((f) => f.blockTime).filter((t): t is number => typeof t === "number" && t > 0);
      const primary = files.find((f) => Boolean(f.manifestSig)) ?? files[0]!;
      repoMap.set(targetRepoId, {
        ...repo,
        files,
        totalBytes,
        updatedAt: times.length ? Math.max(...times) : repo.updatedAt,
        primaryManifestSig: primary.manifestSig ?? repo.primaryManifestSig,
        primarySourceSig: primary.sourceSig || repo.primarySourceSig,
      });
    } else {
      const grouped = inferCommunityGroupKey(row.name);
      const groupId = `${row.chain}:${grouped.org}/${grouped.repoName}`;
      const bucket = unmatchedCommunity.get(groupId) ?? [];
      bucket.push(row);
      unmatchedCommunity.set(groupId, bucket);
    }
  }

  for (const [, rows] of unmatchedCommunity.entries()) {
    const first = rows[0]!;
    const { org, repoName } = inferCommunityGroupKey(first.name);
    const repoId = `${org}/${repoName}`;
    const format = inferFormatFromFilename(first.name);
    const quant = inferQuantFromFilename(first.name);
    const task = inferTaskFromMetadata(first.name, first.summary);
    const files: ModelFileEntry[] = rows.map((r) => ({
      id: `live-${r.manifestSig.slice(0, 12)}`,
      filename: r.name,
      role: inferCommunityGroupKey(r.name).role,
      bytes: r.bytes,
      sha256: r.sha256,
      sourceSig: r.sourceSig,
      manifestSig: r.manifestSig,
      infoHash: r.infoHash,
      chain: r.chain,
      mime: r.mime,
      blockTime: r.blockTime,
      signer: r.signer,
      hasTorrentSeed: r.hasPieces,
      fromLiveBoard: true,
      ...(r.hasSourceSig ? {} : { noMediaPayload: true }),
    }));
    const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
    const times = files.map((f) => f.blockTime).filter((t): t is number => typeof t === "number" && t > 0);
    const params = estimateParamsMillions(first.name, totalBytes);
    const browserRunnable = first.chain === "solana" && format === "GGUF";

    repoMap.set(`${first.chain}:${repoId}`, {
      id: `community-${first.chain}-${repoName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      org,
      name: repoName,
      repoId,
      task,
      taskLabel: TASK_METADATA[task].label,
      format,
      quant,
      paramCountMillions: params.millions,
      paramLabel: params.label,
      chain: first.chain,
      license: "Not specified",
      summary:
        first.summary ||
        `${format} weights published to the ${first.chain === "bsc" ? "BNB Smart Chain" : "Solana"} IQ board.`,
      architecture: `${format} (${quant})`,
      runtimeEngine: format === "GGUF" ? "wllama WASM / llama.cpp" : "ONNX Runtime",
      browserRunnable,
      deviceTier: totalBytes <= 350 * 1024 * 1024 ? "phone-desktop" : "desktop-recommended",
      verified: files.every((f) => f.sha256.length === 64),
      apps: deriveRuntimeApps(format, browserRunnable),
      tags: [format.toLowerCase(), quant.toLowerCase(), first.chain === "bsc" ? "bsc-iq" : "solana-iq"],
      files,
      totalBytes,
      updatedAt: times.length ? Math.max(...times) : null,
      primaryManifestSig: first.manifestSig,
      primarySourceSig: first.sourceSig,
      signer: first.signer,
      origin: "live-community",
      modelCardNotes: [
        `Discovered dynamically from the live ${first.chain === "bsc" ? "BSC IQ" : "Solana IQ"} on-chain board.`,
        "Grouped by filename stem. Every file links to its payload transaction and the gateway /media/ stream.",
      ],
    });
  }

  return Array.from(repoMap.values());
}
