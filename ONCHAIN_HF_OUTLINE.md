# IQ Hub: On-Chain Hugging Face Architecture Outline

Prepared for Zo (IQ Core Team). Describes how `iq-huggingface` (IQ Hub) reuses the live `forevermagnet.sol` index, `iq-gateway` HTTP Range / WebSeed endpoints, `weights.sol` local browser runtimes, and `iq-ethereum-sdk` BSC support with zero new backend infrastructure.

## 1. Shared On-Chain Manifest Format (Forever Magnet v7 Compatible)

IQ Hub reads the exact same Solana and BSC tables already maintained by `forevermagnet.sol`:

- **Solana Board PDA**: `H1jcnTCaMhN6fsT81QyvpBLiNfXeeGn8j2LGTNHsd3f4` (`sha256("forever-magnet:board:v1")`)
- **Live Solana Endpoint**: `GET https://gateway.solanainternet.com/table/H1jcnTCaMhN6fsT81QyvpBLiNfXeeGn8j2LGTNHsd3f4/rows?limit=100`
- **Live BSC Endpoint**: `GET https://gateway.solanainternet.com/table/iq6900-codein-feed-v1/global-feed/rows?network=bsc&kind=forever-magnet&limit=50`
- **BSC IQ Contract**: `0x88af59e58C7E5DcbE7cc12972B90cff3fEEF7223` (BNB Smart Chain Mainnet, Chain ID `56`)

Each row carries a Forever Magnet v7 JSON manifest (`version: 7`, `name`, `bytes`, `mime`, `sha256`, `sourceSig` or `sourceTxHash`, `category: "models"`, `summary`, `url`, and `torrent: { info_hash, piece_length, pieces }`). To unlock first-class Hugging Face metadata without breaking existing Forever Magnet clients, publishers can optionally include three additive fields in v7 manifests:

```json
{
  "version": 7,
  "name": "Pocket-TTS-100M-LM-Main-INT8.onnx",
  "bytes": 76341079,
  "sha256": "f9bd8106b79a0192c1c43399ab938fb24900a95c1c599870d75a884e99000116",
  "sourceSig": "4pQWuTxC4GfSmiK28hTRfsn4c4dVRJ8NMDCD6Toc7VxPPhmM2So9EAMsdV5yssyycUnkqgb9CMg5r762QsTZiY5Z",
  "category": "models",
  "repo": "kyutai/Pocket-TTS-100M",
  "task": "text-to-speech",
  "quant": "INT8"
}
```

Existing Forever Magnet parsers safely ignore unknown keys, so one inscription simultaneously indexes on `forevermagnet.sol`, `weights.sol`, and `IQ Hub`.

## 2. Deterministic Multi-File Repository Grouping

Modern neural models ship as multi-shard pipelines (encoder, decoder, VAE, tokenizer, voice embeddings). IQ Hub resolves flat on-chain board rows into Hugging Face repositories through a 3-stage deterministic pipeline (`src/lib/grouping.ts`):

1. **Content Deduplication**: Rows with identical `(chain, sha256)` collapse to the latest `blockTime`, avoiding duplicate listings when a manifest is re-posted.
2. **Verified Multi-File Repositories**: Known inscribed weights match by SHA-256 or filename prefix so multi-shard models appear as single repositories with total size and per-file roles:
   - `kyutai/Pocket-TTS-100M` (6 files, 139.5 MiB: LM-Main, Mimi-Decoder, Mimi-Encoder, Text Conditioner, Flow Head, Tokenizer)
   - `LiquidAI/LFM2-VL-450M` (7 files, 439.4 MiB: Q4 Decoder, SigLIP2 Vision Encoder, FP16 Embeddings, ONNX graphs, Tokenizer)
   - `IDKiro/SDXS-512-DreamShaper` (6 files, 471.0 MiB: INT8 UNet, CLIP Text Encoder, Full AutoencoderKL VAE, TAESD VAE, Vocab/Merges)
   - `facebook/MusicGen-Small-300M` (4 files, 452.6 MiB: Q4 Decoder, T5 Encoder, 32 kHz EnCodec, Tokenizer)
   - `UsefulSensors/Moonshine-Tiny` (3 files, 27.1 MiB: Encoder, KV-Cache Decoder, Vocab)
   - `hexgrad/Kokoro-82M-v1.0` & `KittenML/KittenTTS-Nano-0.8` (Core ONNX + inscribed voice embeddings)
3. **Permissionless Community Discovery**: Any newly inscribed `.gguf`, `.onnx`, `.onnx_data`, or `.safetensors` file on Solana or BSC automatically groups by filename stem (`<model>-Encoder` / `<model>-Decoder`) and appears in the catalog with zero manual curation.

## 3. Gateway HTTP Range & BitTorrent WebSeed Streaming

Every file row in **Files and versions** exposes three zero-backend delivery paths directly from `https://gateway.solanainternet.com` (with `https://gateway.iqlabs.dev` fallback for metadata):

- **Direct Binary Stream**: `GET /media/<sourceSig>` (or `/media/<sourceTxHash>?network=bsc`) with full `Range` header support for streaming 1.2 GiB+ GGUF and ONNX binaries directly into browser RAM or `curl`.
- **Instant WebSeed `.torrent`**: `GET /torrent/<manifestSig>.torrent` (generated from the v7 `piece_length` and `pieces` SHA-1 table) plus BEP-19 `ws=` magnet links so standard BitTorrent clients swarm alongside the IQ Gateway.
- **Cryptographic Proof**: Every download displays its exact byte length, 64-char SHA-256 digest, BitTorrent v1 infohash, and direct Solscan/BscScan transaction link.

## 4. `weights.sol` "Run in Browser" Integration

Browser-runnable models surface a primary **Run in Browser** CTA in the repo header and right sidebar:

- **GGUF Models** (`Huihui-Qwen3.5-2B`, `Huihui-Qwen3.5-0.8B`, `LFM2-350M`): Deep-link directly to `https://weights.sol.site/?sig=<sourceSig>`, which streams the weights from `gateway.solanainternet.com/media/<sig>`, verifies SHA-256, and executes locally via `wllama` WASM.
- **ONNX Multimodal Pipelines** (Vision, SDXS, Real-ESRGAN 4x, Pocket-TTS, Kokoro, KittenTTS, Moonshine, MusicGen): Launch `https://weights.sol.site/` running ONNX Runtime Web (WebGPU / WASM SIMD) with zero inference server costs.

## 5. Multichain Roadmap (Solana IQ + BSC IQ)

- **Solana IQ (Live Today)**: Batched SIMD-0296/0385 `txv1` chunk writes (3,600 B/chunk, 50 txs per `/tpu/blast` batch) with deterministic burner funding and automatic leftover SOL sweep.
- **BSC IQ (Multichain Ready)**: Integrated chain switcher (`All | Solana | BSC`), live `?network=bsc` gateway table reader, EIP-7623 calldata cost estimator (850 B chunks, 80 KiB `sendCode` batches, 0.0015 BNB linked-list fee + 0.0005 BNB inline manifest fee), and `iq-ethereum-sdk` manifest preview ready as soon as the first BSC model is inscribed.
- **Next Steps for Production Shipping**: Wire wallet signing in `NewModelModal` directly to `forevermagnet/web/app/txv1-blast.ts` (Solana) and `bsc-upload.ts` (BSC), deploy the static Vite bundle onto IQ Pages (`hub.sol.site` or `iqhub.sol`), and share one unified `repo` manifest tag between `forevermagnet.sol`, `weights.sol`, and `IQ Hub`.
