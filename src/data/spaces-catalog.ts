import type { OnChainSpace } from "../types.ts";
import {
  DEFAULT_GATEWAY,
  GATEWAY_POOL,
  gatewayHost,
  INSCRIBE_CODES_URL,
  IQ_LABS_URL,
} from "../lib/links.ts";

const FALLBACK_HOSTS = GATEWAY_POOL.slice(1).map(gatewayHost);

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
    name: gatewayHost(DEFAULT_GATEWAY),
    title: "IQ Gateway",
    tagline: "HTTP Range reads, /media/ streaming, .torrent WebSeeds and table indexing for IQ data.",
    description:
      FALLBACK_HOSTS.length > 0
        ? `Reads IQ sessions from Solana and BSC RPC over plain HTTP with automatic multi-gateway failover across ${FALLBACK_HOSTS.join(", ")}.`
        : "Reads IQ sessions from Solana and BSC RPC and serves them over plain HTTP.",
    url: `${DEFAULT_GATEWAY}/health`,
    runtime: "Rust gateway",
    chainLabel: "Solana + BSC",
    status: "Infrastructure",
    accentColor: "#34d399",
    highlights: [
      "GET /media/<sig> with Range, X-IQ-Digest and RFC 9530 Repr-Digest",
      "GET /table/<pda>/rows and ?network=bsc feeds with automatic failover",
      "GET /torrent/<manifest>.torrent WebSeeds with graceful fallback",
    ],
  },
];
