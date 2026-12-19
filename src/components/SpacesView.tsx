import { VERIFIED_SPACES } from "../data/verified-catalog.ts";
import { ExternalLinkIcon, SpacesIcon } from "./Icons.tsx";

interface SpacesViewProps {
  readonly query: string;
}

export function SpacesView({ query }: SpacesViewProps) {
  const q = query.trim().toLowerCase();
  const spaces = VERIFIED_SPACES.filter((space) => {
    if (!q) return true;
    return `${space.org}/${space.name} ${space.title} ${space.tagline} ${space.runtime}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <section className="section-container" aria-label="On-chain AI Spaces">
      <div className="section-header-row">
        <div>
          <h1 className="section-title">
            <SpacesIcon size={20} />
            <span>Spaces</span>
            <span className="catalog-count">{spaces.length}</span>
          </h1>
          <p className="section-subtitle">
            Live on-chain AI applications and permanent storage infrastructure built on IQ.
          </p>
        </div>
      </div>

      <div className="spaces-grid">
        {spaces.map((space) => (
          <article key={space.id} className="space-card">
            <div className="space-card-banner" style={{ borderTopColor: space.accentColor }}>
              <div className="space-banner-top">
                <span
                  className="space-badge-mark mono-text"
                  style={{ borderColor: space.accentColor, color: space.accentColor }}
                >
                  {space.badgeEmoji}
                </span>
                <span className="space-status-pill">
                  <span className="live-dot live-dot-live" aria-hidden="true" />
                  <span>{space.status}</span>
                </span>
              </div>

              <h2 className="space-card-title">{space.title}</h2>
              <div className="space-card-repo mono-text">
                {space.org}/{space.name}
              </div>
            </div>

            <div className="space-card-body">
              <p className="space-card-tagline">{space.tagline}</p>
              <p className="space-card-desc">{space.description}</p>

              <ul className="space-highlights">
                {space.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>

              <div className="space-card-footer">
                <div className="space-runtime-meta">
                  <span className="mono-text">{space.chainLabel}</span>
                  <span className="meta-dot" aria-hidden="true">·</span>
                  <span>{space.runtime}</span>
                </div>

                <a
                  href={space.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="repo-run-cta"
                >
                  <span>Open Space</span>
                  <ExternalLinkIcon size={12} />
                </a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
