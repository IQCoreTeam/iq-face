# IQ Face

On-chain AI model hub powered by IQ (Solana + BNB Smart Chain). Reads live permanently inscribed weights from the IQ on-chain index, groups multi-file pipelines into Hugging Face-style model repositories, streams binaries over HTTP Range from the IQ Gateway, verifies SHA-256 hashes directly in the browser with Web Crypto, and exports BitTorrent WebSeed `.torrent` files.

See [ONCHAIN_HF_OUTLINE.md](./ONCHAIN_HF_OUTLINE.md) for the full architecture outline, shared v7 manifest schema, and Solana vs BSC cost benchmark.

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

## Logo Options Included

Two transparent 256x256 mascot options are included under `public/` so we can pick whichever fits best:

| Option 1 (Active default): `public/iq-hub-logo.png` | Option 2 (Clean classic homage): `public/iq-face-logo-alt.png` |
| :---: | :---: |
| <img src="public/iq-hub-logo.png" alt="IQ Brain + Chain Halo" width="128" /> | <img src="public/iq-face-logo-alt.png" alt="Classic Chain Homage" width="128" /> |

To swap logos, replace `/iq-hub-logo.png` with `/iq-face-logo-alt.png` in `src/components/Header.tsx` and `index.html`.
