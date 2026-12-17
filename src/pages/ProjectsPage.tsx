import { Link } from "react-router-dom";
import { projects } from "../generated/content";
import type { ProjectItem } from "../types/content";

function ProjectCard({ proj, flagship }: { proj: ProjectItem; flagship: boolean }) {
  return (
    <article
      id={proj.id}
      className={flagship ? "panel panel--flagship project-card" : "panel panel--accent project-card"}
    >
      <div className="panel__header">
        <span>{proj.category ? `${proj.category} · ${proj.role}` : proj.role}</span>
        <span className={flagship ? "status-pill status-pill--ok" : "status-pill status-pill--cyan"}>
          {proj.status}
        </span>
      </div>

      <h2 style={{ margin: 0, fontSize: flagship ? "1.65rem" : "1.45rem" }}>{proj.name}</h2>

      {proj.tagline ? <p className="project-tagline">{proj.tagline}</p> : null}

      {proj.metrics && proj.metrics.length > 0 ? (
        <div className="project-metrics" aria-label={`${proj.name} key capabilities`}>
          {proj.metrics.map((metric) => (
            <span key={metric} className="project-metric-pill">
              {metric}
            </span>
          ))}
        </div>
      ) : null}

      <p className="lead" style={{ fontSize: "1.06rem" }}>
        {proj.summary}
      </p>
      <p className="muted">{proj.description}</p>

      {proj.philosophy ? (
        <div className="project-philosophy">
          <span className="project-philosophy__label">Philosophy · The Frazil Principle</span>
          <p className="project-philosophy__text">{proj.philosophy}</p>
        </div>
      ) : null}

      {proj.architecture ? (
        <div className="project-arch">
          <span className="project-arch__label">Architecture</span>
          <span className="project-arch__text">{proj.architecture}</span>
        </div>
      ) : null}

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
        <div className="btn-group">
          {proj.liveUrl && proj.liveUrl.startsWith("http") ? (
            <a
              href={proj.liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--primary btn--sm"
            >
              Launch {proj.liveLabel} ↗
            </a>
          ) : proj.liveUrl ? (
            <Link to={proj.liveUrl} className="btn btn--primary btn--sm">
              {proj.liveLabel} →
            </Link>
          ) : null}

          {proj.secondaryUrl ? (
            <a
              href={proj.secondaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--secondary btn--sm"
            >
              {proj.secondaryLabel || "Explore"} ↗
            </a>
          ) : null}

          {proj.repoUrl ? (
            <a
              href={proj.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--secondary btn--sm"
            >
              View on GitHub ({proj.repoLabel}) ↗
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function ProjectsPage() {
  const flagshipProjects = projects.filter((p) => p.featured);
  const otherProjects = projects.filter((p) => !p.featured);

  return (
    <>
      <section className="section section--flush">
        <div className="container">
          <div className="eyebrow">
            Agentic DevOps, FinTech MCP Platforms, 3D Graphics &amp; Cloud Infrastructure
          </div>
          <h1>Projects</h1>
          <p className="lead" style={{ marginBottom: "1.25rem" }}>
            Shipped full-stack AI-native products with hosted MCP servers and OAuth 2.1 security,
            alongside WebGL + WebAssembly broadcast graphics, AWS self-service deployment platforms,
            and independent cloud consulting.
          </p>

          <div className="pill-group" style={{ marginBottom: "2rem" }} aria-label="Jump to project">
            {projects.map((proj) => (
              <a key={proj.id} href={`#${proj.id}`} className={proj.featured ? "pill pill--active" : "pill"}>
                {proj.name.split(" — ")[0]}
              </a>
            ))}
          </div>

          <div style={{ display: "grid", gap: "1.5rem" }}>
            {flagshipProjects.map((proj) => (
              <ProjectCard key={proj.id} proj={proj} flagship />
            ))}
          </div>

          {otherProjects.length > 0 ? (
            <>
              <div className="projects-divider">
                <h2 style={{ margin: 0, fontSize: "1.35rem" }}>
                  Enterprise Platforms, Consulting &amp; Interactive Showcase
                </h2>
                <span className="mono small dim">
                  Production infrastructure, WebGL + WASM &amp; private cloud builds
                </span>
              </div>

              <div style={{ display: "grid", gap: "1.5rem" }}>
                {otherProjects.map((proj) => (
                  <ProjectCard key={proj.id} proj={proj} flagship={false} />
                ))}
              </div>
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}
