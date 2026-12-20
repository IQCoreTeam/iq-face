import type { OnChainSpace } from "../types.ts";
import { DEFAULT_GATEWAY, FALLBACK_GATEWAY, INSCRIBE_CODES_URL, IQ_LABS_URL } from "../lib/links.ts";

export const VERIFIED_SPACES: readonly OnChainSpace[] = [
  {
    id: "iq-labs",
    org: "IQCoreTeam",
    name: "iqlabs.dev",
    title: "IQ Labs",
    tagline: "The team behind the IQ Code-In protocol for writing files and data into chain state.",
    description: "Project site for the Solana and EVM IQ contracts this hub reads from.",
    url: `${IQ_LABS_URL}/`,
    runtime: "Static site",
    chainLabel: "Solana + EVM",
    status: "Running",
    accentColor: "#a855f7",
    highlights: [
      "Publishes the @iqlabs-official Solana and EVM SDKs",
      "Code-In sessions, tables and linked-list writes",
      "Same contracts that back the board read by this hub",
    ],
  },
  {
    id: "inscribe-codes",
    org: "IQCoreTeam",
    name: "inscribe.codes",
    title: "Inscribe Codes",
    tagline: "Inscribe apps, sites and media on chain through IQ.",
    description: "Browser inscription studio for Code-In uploads and IQ Pages deployments.",
    url: `${INSCRIBE_CODES_URL}/`,
    runtime: "IQ Code-In",
    chainLabel: "Solana + EVM",
    status: "Running",
    accentColor: "#eab308",
    highlights: [
      "Burner upload sessions with leftover refund",
      "IQ Pages static hosting",
      "Solana and BNB Smart Chain targets",
    ],
  },
  {
    id: "iq-gateway",
    org: "IQCoreTeam",
    name: "gateway.solanainternet.com",
    title: "IQ Gateway",
    tagline: "HTTP Range reads, /media/ streaming, .torrent WebSeeds and table indexing for IQ data.",
    description: `Reads IQ sessions from Solana and BSC RPC and serves them over plain HTTP. Fallback host: ${new URL(FALLBACK_GATEWAY).host}.`,
    url: `${DEFAULT_GATEWAY}/health`,
    runtime: "Rust gateway",
    chainLabel: "Solana + BSC",
    status: "Infrastructure",
    accentColor: "#34d399",
    highlights: [
      "GET /media/<sig> with Range and X-IQ-Digest",
      "GET /table/<pda>/rows and ?network=bsc feeds",
      "GET /torrent/<manifest>.torrent WebSeeds",
    ],
  },
];
