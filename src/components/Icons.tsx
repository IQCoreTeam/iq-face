import type { TaskId } from "../types.ts";

export function IqFaceLogo({ size = 32 }: { size?: number }) {
  return (
    <img
      src="/iq-hub-logo.png"
      alt=""
      width={size}
      height={size}
      decoding="async"
      aria-hidden="true"
      className="brand-emblem"
    />
  );
}

export const IqHubLogo = IqFaceLogo;

interface OrgMarkPalette {
  readonly bg: string;
  readonly fg: string;
  readonly render: () => React.ReactNode;
}

const ORG_MARKS: Record<string, OrgMarkPalette> = {
  LiquidAI: {
    bg: "#1e1b4b",
    fg: "#a5b4fc",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2L13.2 8L8 14L2.8 8L8 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 5L10.5 8L8 11L5.5 8L8 5Z" fill="currentColor" />
      </svg>
    ),
  },
  facebook: {
    bg: "#172554",
    fg: "#60a5fa",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M2.2 9.4C2.2 6.8 3.6 4.8 5.2 4.8C6.6 4.8 7.5 6.4 8 7.8C8.5 6.4 9.4 4.8 10.8 4.8C12.4 4.8 13.8 6.8 13.8 9.4C13.8 10.8 12.9 11.6 11.8 11.6C10.5 11.6 9.5 10.1 8 7.8C6.5 10.1 5.5 11.6 4.2 11.6C3.1 11.6 2.2 10.8 2.2 9.4Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  kyutai: {
    bg: "#052e16",
    fg: "#4ade80",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3.2 10.2V5.8M6.4 12.2V3.8M9.6 10.8V5.2M12.8 9.4V6.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  "huihui-ai": {
    bg: "#172554",
    fg: "#93c5fd",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4.2 3.5v9M11.8 3.5v9M4.2 8h7.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  IDKiro: {
    bg: "#082f49",
    fg: "#38bdf8",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2.2L9.7 6.3L13.8 8L9.7 9.7L8 13.8L6.3 9.7L2.2 8L6.3 6.3L8 2.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    ),
  },
  hexgrad: {
    bg: "#2e1065",
    fg: "#c4b5fd",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2.2L13 5.1V10.9L8 13.8L3 10.9V5.1L8 2.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="1.8" fill="currentColor" />
      </svg>
    ),
  },
  KittenML: {
    bg: "#500724",
    fg: "#f472b6",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3.2 12V4.2L6.2 6.6H9.8L12.8 4.2V12L8 13.4L3.2 12Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="6.2" cy="9.2" r="0.9" fill="currentColor" />
        <circle cx="9.8" cy="9.2" r="0.9" fill="currentColor" />
      </svg>
    ),
  },
  UsefulSensors: {
    bg: "#451a03",
    fg: "#fbbf24",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="1.8" fill="currentColor" />
        <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="3 2" />
        <path d="M8 1.8V3.2M8 12.8V14.2M1.8 8H3.2M12.8 8H14.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    ),
  },
  xinntao: {
    bg: "#083344",
    fg: "#22d3ee",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.5" y="7.5" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8.5 7.5L13.5 2.5M10 2.5H13.5V6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  IQCoreTeam: {
    bg: "#3b0764",
    fg: "#d8b4fe",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="10" height="10" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="6.2" cy="8" r="1.2" fill="currentColor" />
        <circle cx="9.8" cy="8" r="1.2" fill="currentColor" />
        <path d="M7.4 8h1.2" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    ),
  },
  "iq-board": {
    bg: "#042f2e",
    fg: "#2dd4bf",
    render: () => (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.4" y="5.5" width="6" height="5" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <rect x="7.6" y="5.5" width="6" height="5" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    ),
  },
};

function hashOrgIndex(org: string): number {
  let h = 0;
  for (let i = 0; i < org.length; i++) h = (h * 31 + org.charCodeAt(i)) >>> 0;
  return h;
}

const FALLBACK_PALETTES = [
  { bg: "#1e293b", fg: "#94a3b8" },
  { bg: "#172554", fg: "#93c5fd" },
  { bg: "#064e3b", fg: "#6ee7b7" },
  { bg: "#3b0764", fg: "#d8b4fe" },
] as const;

export function OrgAvatar({ org, size = 16 }: { org: string; size?: number }) {
  const known = ORG_MARKS[org];
  const palette = known ?? FALLBACK_PALETTES[hashOrgIndex(org) % FALLBACK_PALETTES.length]!;
  return (
    <span
      className="org-avatar"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: palette.bg,
        color: palette.fg,
      }}
    >
      {known ? (
        known.render()
      ) : (
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 2.5L13 5.5V10.5L8 13.5L3 10.5V5.5L8 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

export function TaskIcon({ task }: { task: TaskId }) {
  switch (task) {
    case "text-generation":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 4h10M3 8h7M3 12h5M11.5 9.5L14 12l-2.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "vision":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M1.5 8s2.5-4 6.5-4 6.5 4 6.5 4-2.5 4-6.5 4-6.5-4-6.5-4Z" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case "text-to-image":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="5.8" cy="6" r="1.2" fill="currentColor" />
          <path d="M3.5 11.5l3-3 2 2 2-2.2 2 3.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "image-upscaling":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5l4.5-4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "text-to-speech":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 6.5h2.5l3.5-3v9l-3.5-3H2.5v-3Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M11 5.5a3.2 3.2 0 0 1 0 5M13 3.8a5.6 5.6 0 0 1 0 8.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case "speech-to-text":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="5.5" y="2" width="5" height="7.5" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3.5 7.8a4.5 4.5 0 0 0 9 0M8 12.3v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "text-to-music":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M6.5 12V4l7-1.5V10.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="4.8" cy="12" r="1.7" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="11.8" cy="10.5" r="1.7" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      );
  }
}

export function SearchIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.5" />
      <path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CubeIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.8 13.5 4.8v6.4L8 14.2 2.5 11.2V4.8L8 1.8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8 8v6.2M8 8 13.5 4.8M8 8 2.5 4.8" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function DatabaseIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <ellipse cx="8" cy="3.8" rx="5.2" ry="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.8 3.8v8.4c0 1.1 2.3 2 5.2 2s5.2-.9 5.2-2V3.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.8 8c0 1.1 2.3 2 5.2 2s5.2-.9 5.2-2" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function SpacesIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1.1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function BoltIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.3 1.5 3.4 9h4.1l-.8 5.5L12.6 7H8.5l.8-5.5Z" />
    </svg>
  );
}

export function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function LinkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6.6 9.4l2.8-2.8M5.2 10.8l-1.3 1.3a2.2 2.2 0 1 1-3.1-3.1l1.8-1.8a2.2 2.2 0 0 1 3.1 0M10.8 5.2l1.3-1.3a2.2 2.2 0 1 1 3.1 3.1l-1.8 1.8a2.2 2.2 0 0 1-3.1 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function WalletIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.5" width="12" height="9.5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 8.2h4v2.6h-4a1.3 1.3 0 0 1 0-2.6Z" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 3.5V2.6a1 1 0 0 1 1-1h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function CheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8.5 6.3 11.8 13 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HeartIcon({ size = 13, filled = false }: { size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill={filled ? "currentColor" : "none"} aria-hidden="true">
      <path
        d="M8 13.7S2 9.8 2 5.6A3.2 3.2 0 0 1 8 3.9a3.2 3.2 0 0 1 6 1.7C14 9.8 8 13.7 8 13.7Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DownloadIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.5v8M4.8 7.5 8 10.8l3.2-3.3M2.8 13h10.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FileIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 2h5.2L12.5 5.3V14H4V2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M9 2v3.5h3.5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function ShieldCheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.6 13.2 3.6v4c0 3.2-2.2 5.5-5.2 6.8C5 13.1 2.8 10.8 2.8 7.6v-4L8 1.6Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M5.6 8 7.3 9.7 10.6 6.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BranchIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="4.5" cy="3.5" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="4.5" cy="12.5" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.5" cy="6" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.5 5.1v5.8M11.5 7.6c0 2.4-2 2.9-7 2.9" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function SunIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function MoonIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M13 9.7A5.4 5.4 0 0 1 6.3 3a5.5 5.5 0 1 0 6.7 6.7Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function PlusIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function ExternalLinkIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SlidersIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="5.5" cy="4" r="1.5" fill="currentColor" />
      <circle cx="10.5" cy="8" r="1.5" fill="currentColor" />
      <circle cx="6.5" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

export function CloseIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
