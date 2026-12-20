# IQ Face: On-Chain AI Model Hub Architecture Outline

Prepared for IQ Core Team. Describes how `iq-huggingface` (IQ Face) reads the live Solana and BSC IQ tables, streams verified binaries through the IQ Gateway, verifies SHA-256 hashes client-side with Web Crypto, and prepares v7 manifests with zero custom backend infrastructure.

## 1. Shared On-Chain Index Format (v7 JSON Manifest)

IQ Face reads live on-chain table records over plain HTTP:

- **Solana Board PDA**: `H1jcnTCaMhN6fsT81QyvpBLiNfXeeGn8j2LGTNHsd3f4`
- **Live Solana Endpoint**: `GET https://gateway.solanainternet.com/table/H1jcnTCaMhN6fsT81QyvpBLiNfXeeGn8j2LGTNHsd3f4/rows?limit=100`
- **Live BSC Endpoint**: `GET https://gateway.solanainternet.com/table/iq6900-codein-feed-v1/global-feed/rows?network=bsc&kind=forever-magnet&limit=50`
- **BSC IQ Contract**: `0x88af59e58C7E5DcbE7cc12972B90cff3fEEF7223` (BNB Smart Chain Mainnet, Chain ID `56`)

Each row carries a v7 JSON manifest (`version: 7`, `name`, `bytes`, `mime`, `sha256`, `sourceSig` or `sourceTxHash`, `category`, `summary`, and optional `torrent: { info_hash, piece_length, pieces }`). Publishers can include additive metadata fields (`repo`, `task`, `quant`, `license`) so newly inscribed multi-file weights group cleanly under a single repository:

```json
{
  "version": 7,
  "name": "Pocket-TTS-100M-LM-Main-INT8.onnx",
  "bytes": 76341079,
  "mime": "application/octet-stream",
  "sha256": "f9bd8106b79a0192c1c43399ab938fb24900a95c1c599870d75a884e99000116",
  "sourceSig": "4pQWuTxC4GfSmiK28hTRfsn4c4dVRJ8NMDCD6Toc7VxPPhmM2So9EAMsdV5yssyycUnkqgb9CMg5r762QsTZiY5Z",
  "category": "models",
  "repo": "kyutai/Pocket-TTS-100M",
  "task": "text-to-speech",
  "quant": "INT8",
  "license": "CC-BY-4.0"
}
```

## 2. Deterministic Multi-File Grouping and Live Datasets

1. **Content Deduplication**: Rows with identical `(chain, sha256)` collapse to the latest `blockTime`.
2. **Multi-File Model Repositories** (`src/lib/grouping.ts`): Shards belonging to the same model pipeline (encoder, decoder, UNet, VAE, tokenizer, voice embeddings) group into a single Hugging Face-style repository with exact total byte counts and per-file roles. Newly inscribed `.gguf`, `.onnx`, `.onnx_data`, and `.safetensors` files group automatically by filename stem.
3. **Datasets and Non-Model Archives** (`src/lib/datasets.ts`): Combines curated voice embedding / tokenizer datasets with live non-model rows read from the shared IQ board (software images, videos, text records) under the Datasets tab.

## 3. Static-Safe Deep URL Routing

All views, repositories, tabs, and open file inspectors sync with `location.search` via `history.pushState` / `popstate` (`src/lib/routing.ts`), keeping direct links 100% compatible with static IQ Pages hosting (no server-side path rewrites required):

- Model card: `?model=kyutai/Pocket-TTS-100M`
- Files tab + open file inspector: `?model=kyutai/Pocket-TTS-100M&tab=files&file=Pocket-TTS-100M-LM-Main-INT8.onnx`
- On-chain proof tab: `?model=kyutai/Pocket-TTS-100M&tab=proof`
- Datasets & Spaces: `?view=datasets`, `?dataset=hexgrad/kokoro-82m-voice-embeddings`, `?view=spaces`

## 4. Gateway Streaming, WebSeed Torrents, and Live SHA-256 Verification

Every file in **Files and versions** opens a file inspector drawer (`src/components/FileInspector.tsx`) backed by `src/lib/verify.ts`:

- **Direct HTTP Range Stream**: `GET /media/<sourceSig>` (or `/media/<sourceTxHash>?network=bsc`).
- **Live Browser Verification**: Files up to 160 MiB stream into the browser and hash locally with `crypto.subtle.digest("SHA-256")` against the manifest digest. Larger shards verify `Content-Length` and the gateway's `X-IQ-Digest` / `Repr-Digest` header via `HEAD`, clearly distinguishing gateway attestation from local hashing.
- **BitTorrent WebSeeds**: `.torrent` and BEP-19 magnet links are generated strictly when a real Solana `manifestSig` and 40-char `infoHash` exist on chain (`GET /torrent/<manifestSig>.torrent`).

## 5. Multichain Cost Estimation and Wallet Discovery

- **Solana IQ**: Queries the live SIMD-0296 `txv1` feature gate (`txv1aq4pp281K9um3tnPgkfX8UqtFT6wcVW3hNezGLL`) via Solana RPC to quote 3,600 B `txv1` chunks (50 txs per `/tpu/blast` batch) vs legacy 850 B chunks, plus rent and upload fees.
- **BSC IQ**: Queries live `eth_gasPrice` (defaulting to the measured 0.05 Gwei BSC floor) and live contract `basicFee()` (0.0005 BNB) / `linkedListFee()` (0.0015 BNB) from `0x88af59e58C7E5DcbE7cc12972B90cff3fEEF7223`. Models EIP-7623 calldata gas (~3.38M gas per 80 KiB `sendCode` batch) and flags files over 25 MiB (recommending Solana for multi-100 MB / GB weights) and over 96 MiB (current single-file BSC gateway read ceiling).
- **Wallets & Local Hashing** (`src/lib/wallets.ts`, `src/lib/manifest.ts`): Discovers Solana wallets (Wallet Standard + injected Phantom/Solflare/Backpack) and EVM wallets (EIP-6963 + `window.ethereum` with automatic switch to BSC chainId 56), reads live wallet balances, hashes local files client-side with Web Crypto, and exports clean v7 manifest JSON ready for inscription on `inscribe.codes`.

## 6. Included Brand Assets

Two transparent 256x256 mascot logos are bundled under `public/`:
- `public/iq-hub-logo.png` (active default: IQ Brain + Chain Halo)
- `public/iq-face-logo-alt.png` (alternate: Clean 1:1 Classic Homage)

Powered by IQ.
