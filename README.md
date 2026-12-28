# IQ Face

On-chain AI model hub powered by IQ (Solana + BNB Smart Chain). Reads live permanently inscribed weights from the IQ on-chain index, groups multi-file pipelines into Hugging Face-style model repositories, streams binaries over HTTP Range with automatic multi-gateway failover, verifies SHA-256 hashes directly in the browser with Web Crypto, and supports BitTorrent WebSeed `.torrent` links when available.

See [ONCHAIN_HF_OUTLINE.md](./ONCHAIN_HF_OUTLINE.md) for the full architecture outline, shared v7 manifest schema, and measured Solana vs BSC cost benchmark.

## Gateway Configuration

By default, IQ Face routes across an ordered multi-gateway pool (`https://gateway.iqlabs.dev`, then `https://gateway.solanainternet.com`) and fails over automatically on `415`, `404`, `429`, `451`, `5xx`, and network errors across `/table/.../rows`, `/media/...`, and `/torrent/...` while verifying SHA-256, `X-IQ-Digest`, and RFC 9530 `Repr-Digest` identically across gateways.

Override the primary or fallback gateways at build time with Vite environment variables:

```bash
VITE_IQ_GATEWAY_URL=https://gateway.iqlabs.dev
VITE_IQ_GATEWAY_FALLBACKS=https://gateway.solanainternet.com
```

## Screenshots

### Model Catalog (Dark Theme)
![IQ Face dark mode catalog](docs/screenshots/catalog-dark.png)

### Files and Versions + Live In-Browser SHA-256 Verification
![IQ Face file inspector with live Web Crypto SHA-256 verification](docs/screenshots/file-inspector-sha256.png)

### Model Catalog (Light Theme)
![IQ Face light mode catalog](docs/screenshots/catalog-light.png)

## Logo Options Included

Two transparent 256x256 mascot options are bundled under `public/` so you can pick whichever fits best:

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
