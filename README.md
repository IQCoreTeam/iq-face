# IQ Face

> **Note for Zo:** Use this, fork it, take parts, make it public, or scrap it. Do whatever you want with it.

On-chain AI model hub powered by IQ (Solana + BNB Smart Chain). Reads live permanently inscribed weights from the IQ on-chain index, groups multi-file pipelines into Hugging Face-style model repositories, streams binaries over HTTP Range from the IQ Gateway, verifies SHA-256 hashes directly in the browser with Web Crypto, and exports BitTorrent WebSeed `.torrent` files.

See [ONCHAIN_HF_OUTLINE.md](./ONCHAIN_HF_OUTLINE.md) for the full architecture outline, shared v7 manifest schema, and measured Solana vs BSC cost benchmark.

## Screenshots

### Model Catalog (Dark Theme)
![IQ Face dark mode catalog](docs/screenshots/catalog-dark.png)

### Files and Versions + Live In-Browser SHA-256 Verification
![IQ Face file inspector with live Web Crypto SHA-256 verification](docs/screenshots/file-inspector-sha256.png)

### Model Catalog (Light Theme)
![IQ Face light mode catalog](docs/screenshots/catalog-light.png)

## Logo Options Included

Two transparent 256x256 mascot options are bundled under `public/` so we can pick whichever fits best:

| Option 1 (Active default): `public/iq-hub-logo.png` | Option 2 (Clean classic homage): `public/iq-face-logo-alt.png` |
| :---: | :---: |
| <img src="public/iq-hub-logo.png" alt="IQ Brain + Chain Halo" width="128" /> | <img src="public/iq-face-logo-alt.png" alt="Classic Chain Homage" width="128" /> |

To swap logos, replace `/iq-hub-logo.png` with `/iq-face-logo-alt.png` in `src/components/Header.tsx` and `index.html`.

## Quick Start

```bash
npm install
npm run dev
```

Run checks and production build:

```bash
npm run typecheck
npm test
npm run build
```
