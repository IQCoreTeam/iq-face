import { VERIFIED_SPACES } from "../data/spaces-catalog.ts";
import { ExternalLinkIcon, OrgAvatar, SpacesIcon } from "./Icons.tsx";

interface SpacesViewProps {
  readonly query: string;
  readonly onResetSearch?: () => void;
}

export function SpacesView({ query, onResetSearch }: SpacesViewProps) {
  const q = query.trim().toLowerCase();
  const spaces = VERIFIED_SPACES.filter((space) => {
    if (!q) return true;
    return `${space.org}/${space.name} ${space.title} ${space.tagline} ${space.runtime} ${space.chainLabel}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <section className="section-container" aria-label="IQ ecosystem apps">
      <div className="section-header-row">
        <div>
          <h1 className="section-title">
            <SpacesIcon size={20} />
            <span>Spaces</span>
            <span className="catalog-count">{spaces.length}</span>
          </h1>
          <p className="section-subtitle">
            Live IQ protocol sites, inscription tools, and HTTP gateway infrastructure.
          </p>
        </div>
      </div>

      {spaces.length === 0 ? (
        <div className="empty-catalog-card">
          <h2 className="empty-catalog-title">No matching Spaces</h2>
          <p className="empty-catalog-desc">
            No live IQ services matched &quot;{query}&quot;.
          </p>
          {onResetSearch && (
            <div className="empty-catalog-actions">
              <button type="button" className="btn-secondary" onClick={onResetSearch}>
                Clear search
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="spaces-grid">
          {spaces.map((space) => (
            <article key={space.id} className="space-card">
              <div className="space-card-banner" style={{ borderTopColor: space.accentColor }}>
                <div className="space-banner-top">
                  <OrgAvatar org={space.org} size={28} />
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
      )}
    </section>
  );
}
