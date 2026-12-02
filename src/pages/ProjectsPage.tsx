import { Link } from "react-router-dom";
import { projects } from "../generated/content";

export function ProjectsPage() {
  return (
    <>
      <section className="section section--flush">
        <div className="container">
          <div className="eyebrow">3D Graphics, Platforms & Consulting</div>
          <h1>Projects</h1>
          <p className="lead" style={{ marginBottom: "2rem" }}>
            WebGL + WebAssembly broadcast and weather systems, AWS self-service deployment
            platforms, independent infrastructure consulting, and interactive 3D visualizations.
          </p>

          <div style={{ display: "grid", gap: "1.5rem" }}>
            {projects.map((proj) => (
              <article key={proj.id} id={proj.id} className="panel panel--accent">
                <div className="panel__header">
                  <span>{proj.role}</span>
                  <span className="status-pill status-pill--ok">{proj.status}</span>
                </div>

                <h2 style={{ margin: 0, fontSize: "1.55rem" }}>{proj.name}</h2>
                <p className="lead" style={{ fontSize: "1.06rem" }}>
                  {proj.summary}
                </p>
                <p className="muted">{proj.description}</p>

                <ul className="role-card__list">
                  {proj.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>

                <div className="tag-row">
                  {proj.badges.map((badge) => (
                    <span key={badge} className="tag tag--highlight">
                      {badge}
                    </span>
                  ))}
                </div>

                <div className="panel__footer">
                  {proj.repoUrl ? (
                    <a
                      href={proj.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn--primary btn--sm"
                    >
                      View on GitHub ({proj.repoLabel}) ↗
                    </a>
                  ) : null}
                  {proj.liveUrl && proj.liveUrl.startsWith("http") ? (
                    <a
                      href={proj.liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn--primary btn--sm"
                    >
                      Visit {proj.liveLabel} ↗
                    </a>
                  ) : proj.liveUrl ? (
                    <Link to={proj.liveUrl} className="btn btn--primary btn--sm">
                      {proj.liveLabel} →
                    </Link>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
