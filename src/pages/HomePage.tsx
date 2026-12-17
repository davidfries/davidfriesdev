import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  HERO_FORMATIONS,
  ParticleField3D,
  type HeroFormation,
  type ParticleHeroStats,
} from "../components/viz/ParticleField3D";
import { experience, person, projects, stats } from "../generated/content";

export function HomePage() {
  const [formation, setFormation] = useState<HeroFormation>("supercell");
  const [autoMorph, setAutoMorph] = useState<boolean>(true);
  const [paused, setPaused] = useState<boolean>(false);
  const [heroStats, setHeroStats] = useState<ParticleHeroStats>({
    fps: 60,
    particles: 26000,
    renderer: "WebGL2",
    formationLabel: "Supercell",
    telemetryTag: "58 dBZ CORE · 74 kt UPDRAFT",
  });

  useEffect(() => {
    if (!autoMorph || paused) return;
    const order: HeroFormation[] = ["supercell", "doppler", "blizzard", "jetstream"];
    const timer = window.setInterval(() => {
      setFormation((prev) => {
        const idx = order.indexOf(prev);
        return order[(idx + 1) % order.length];
      });
    }, 8500);
    return () => window.clearInterval(timer);
  }, [autoMorph, paused]);

  const handleSelectFormation = (next: HeroFormation) => {
    setFormation(next);
    setAutoMorph(false);
  };

  return (
    <>
      <section className="hero-stage" aria-label="Interactive 3D weather particle hero">
        <ParticleField3D
          formation={formation}
          paused={paused}
          onStats={setHeroStats}
        />
        <div className="hero-stage__scrim" aria-hidden="true" />

        <div className="container hero-stage__content">
          <div className="hero-stage__interactive">
            <div className="eyebrow">
              {person.location} · {person.coordinates}
            </div>
            <h1 className="hero-stage__title">
              {person.name} <span className="accent">({person.preferredName})</span>
            </h1>
            <p className="lead hero-stage__lead">{person.tagline}</p>
            <p className="muted" style={{ maxWidth: "56ch", marginBottom: "1.65rem" }}>
              {person.subtitle}
            </p>
            <div className="btn-group">
              <Link to="/lab/" className="btn btn--primary">
                Longmont Hail 3D Storm Lab →
              </Link>
              <Link to="/systems/" className="btn btn--secondary">
                AWS Infrastructure Blueprint
              </Link>
              <a
                href={person.resumePath}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn--ghost"
              >
                Resume PDF ↗
              </a>
            </div>
          </div>
        </div>

        <div className="container hero-hud-bar">
          <div className="hero-hud" role="region" aria-label="3D particle sculpture controls">
            <div className="hero-hud__modes">
              {HERO_FORMATIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={formation === item.id ? "pill pill--active" : "pill"}
                  onClick={() => handleSelectFormation(item.id)}
                  title={item.subtitle}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="hero-hud__telemetry">
              <span className="status-pill status-pill--cyan">{heroStats.telemetryTag}</span>
              <span>
                Engine: <strong>{heroStats.renderer}</strong>
              </span>
              <span>
                Vertices: <strong>{heroStats.particles.toLocaleString()}</strong>
              </span>
              <span>
                FPS: <strong>{paused ? "PAUSED" : heroStats.fps}</strong>
              </span>
              <button
                type="button"
                className={autoMorph ? "pill pill--active" : "pill"}
                onClick={() => setAutoMorph((a) => !a)}
              >
                Auto-Cycle: {autoMorph ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? "Play" : "Pause"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--flush" aria-label="Career scale highlights">
        <div className="container">
          <div className="telemetry-strip">
            {stats.map((item) => (
              <div key={item.label} className="kpi-card">
                <div className="kpi-card__label">{item.label}</div>
                <div className="kpi-card__value">{item.value}</div>
                <div className="kpi-card__detail">{item.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="home-flagship-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Shipped Products · Agentic DevOps &amp; FinTech MCP</div>
              <h2 id="home-flagship-heading">Built &amp; shipped end-to-end for humans and AI agents</h2>
              <p className="muted">
                Independently architected, deployed, and operated production full-stack platforms
                with hosted MCP servers, OAuth 2.1 security, declarative IaC, and zero-upload /
                zero-cost engineering.
              </p>
            </div>
            <Link to="/projects/" className="btn btn--secondary">
              Explore All Projects →
            </Link>
          </div>

          <div className="grid-2">
            {projects
              .filter((proj) => proj.featured)
              .map((proj) => (
                <article key={proj.id} className="panel panel--flagship panel--interactive">
                  <div className="panel__header">
                    <span>{proj.category || proj.role}</span>
                    <span className="status-pill status-pill--ok">{proj.status}</span>
                  </div>

                  <h3 className="panel__title">
                    <Link to={`/projects/#${proj.id}`}>{proj.name}</Link>
                  </h3>

                  {proj.tagline ? <p className="project-tagline">{proj.tagline}</p> : null}

                  <p className="panel__body">{proj.summary}</p>

                  {proj.philosophy ? (
                    <p className="project-philosophy__excerpt">{proj.philosophy}</p>
                  ) : null}

                  {proj.metrics && proj.metrics.length > 0 ? (
                    <div className="project-metrics" aria-label={`${proj.name} key metrics`}>
                      {proj.metrics.map((metric) => (
                        <span key={metric} className="project-metric-pill">
                          {metric}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <ul className="role-card__list small">
                    {proj.highlights.slice(0, 3).map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>

                  <div className="tag-row">
                    {proj.badges.slice(0, 6).map((badge) => (
                      <span key={badge} className="tag tag--highlight">
                        {badge}
                      </span>
                    ))}
                  </div>

                  <div className="panel__footer">
                    {proj.liveUrl && proj.liveUrl.startsWith("http") ? (
                      <a
                        href={proj.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--primary btn--sm"
                      >
                        Launch {proj.liveLabel} ↗
                      </a>
                    ) : null}
                    <Link to={`/projects/#${proj.id}`} className="btn btn--ghost btn--sm">
                      Full Breakdown →
                    </Link>
                  </div>
                </article>
              ))}
          </div>
        </div>
      </section>

      <section className="section section--subtle" aria-labelledby="home-spotlight-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Core Focus · AWS Infra &amp; Real-Data 3D Graphics</div>
              <h2 id="home-spotlight-heading">Interactive architecture &amp; live-data visualization</h2>
              <p className="muted">
                Inspect a high-detail Multi-AZ AWS VPC &amp; Pulumi self-service deployment
                platform, or scrub through real archived KFTG radar scans of the May 9, 2023
                Longmont 2&quot;+ hail storm progression starting at 04:20Z.
              </p>
            </div>
          </div>

          <div className="grid-2">
            <article className="panel panel--accent panel--interactive">
              <div className="panel__header">
                <span>AWS Multi-AZ VPC · Pulumi PaaS</span>
                <span className="status-pill status-pill--ok">20 AWS Services</span>
              </div>
              <h3 className="panel__title">
                <Link to="/systems/">High-Detail AWS Production &amp; Deployment Blueprint</Link>
              </h3>
              <p className="panel__body">
                Interactive architectural blueprint spanning Route 53, CloudFront + WAF, Multi-AZ
                ALB, ECS Fargate broadcast/radar APIs, EC2 NVMe workers, Multi-AZ RDS, S3/SQS
                endpoints, Pulumi Automation API self-service deploys, and simulated AZ-a failover.
              </p>
              <div className="tag-row">
                {["ECS Fargate", "EC2 ASG", "Pulumi Automation", "RDS Multi-AZ", "Grafana Cloud"].map(
                  (tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  )
                )}
              </div>
              <div className="panel__footer">
                <Link to="/systems/" className="btn btn--primary btn--sm">
                  Open AWS Blueprint →
                </Link>
                <span className="mono small dim">us-east-1a / 1b</span>
              </div>
            </article>

            <article className="panel panel--accent panel--interactive">
              <div className="panel__header">
                <span>Real KFTG NEXRAD + NWS Archive</span>
                <span className="status-pill status-pill--danger">73 dBZ · 2.0&quot;+ Hail</span>
              </div>
              <h3 className="panel__title">
                <Link to="/lab/#longmont-hail">May 9, 2023 Longmont 2&quot;+ Hail Storm (3D)</Link>
              </h3>
              <p className="panel__body">
                Cached historical KFTG WSR-88D reflectivity (N0B) and storm-relative velocity
                (N0S) rendered in 3D WebGL2 from 04:20Z hail core ignition through 73 dBZ peak and
                2.00&quot;+ hen-egg hail over Longmont, Erie, and Frederick — synced with NWS
                Boulder warnings, LSRs, KLMO METARs, and ERA5 shear.
              </p>
              <div className="tag-row">
                {["KFTG N0B/N0S", "Hail Core Track", "KLMO METARs", "NWS Warnings", "Three.js"].map(
                  (tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  )
                )}
              </div>
              <div className="panel__footer">
                <Link to="/lab/#longmont-hail" className="btn btn--primary btn--sm">
                  Launch 3D Hail Replay →
                </Link>
                <span className="mono small dim">03:42Z – 05:55Z</span>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="home-lab-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Graphics, Shaders &amp; Historical Radar</div>
              <h2 id="home-lab-heading">Interactive 3D Lab</h2>
              <p className="muted">
                Real NEXRAD Doppler severe hail progression data paired with custom WebGL2
                atmospheric particle shaders and 3D baroclinic wind-shear simulations.
              </p>
            </div>
            <Link to="/lab/" className="btn btn--secondary">
              Open Full 3D Lab →
            </Link>
          </div>

          <div className="grid-3">
            <article className="panel panel--interactive">
              <div className="panel__header">
                <span>Real KFTG Data · 3D</span>
                <span className="status-pill status-pill--danger">May 9, 2023</span>
              </div>
              <h3 className="panel__title">
                <Link to="/lab/#longmont-hail">Longmont 2&quot;+ Hail Core Progression</Link>
              </h3>
              <p className="panel__body">
                Scrub through 44 real WSR-88D reflectivity &amp; SRM velocity scans from smooth
                03:47Z foothills genesis through 04:20Z ignition, the 73 dBZ core, PWAT/wind shear,
                and 2.00&quot; LSRs.
              </p>
              <div className="panel__footer">
                <Link to="/lab/#longmont-hail">Open Hail Replay →</Link>
                <span className="mono small dim">466 KB JSON</span>
              </div>
            </article>

            <article className="panel panel--interactive">
              <div className="panel__header">
                <span>WebGL2 · Weather GLSL</span>
                <span className="status-pill status-pill--cyan">Up to 60k pts</span>
              </div>
              <h3 className="panel__title">
                <Link to="/lab/#sculptor">3D Atmospheric Particle Studio</Link>
              </h3>
              <p className="panel__body">
                Morph up to 60,000 GPU particles between a Supercell Mesocyclone, Hurricane
                Eyewall, Alpine Blizzard advection, Doppler Volume, and 250 hPa Jet Stream.
              </p>
              <div className="panel__footer">
                <Link to="/lab/#sculptor">Open Particle Studio →</Link>
                <span className="mono small dim">Custom GLSL</span>
              </div>
            </article>

            <article className="panel panel--interactive">
              <div className="panel__header">
                <span>3D Physics · Pressure Layers</span>
                <span className="status-pill status-pill--ok">Coriolis Swarm</span>
              </div>
              <h3 className="panel__title">
                <Link to="/lab/#constellation">3D Wind-Vector &amp; Pressure Swarm</Link>
              </h3>
              <p className="panel__body">
                Multi-altitude air-parcel simulation across 1000, 500, and 250 hPa pressure layers
                connected by wind-shear vectors around a pointer-driven cyclone core.
              </p>
              <div className="panel__footer">
                <Link to="/lab/#constellation">Open Wind Swarm →</Link>
                <span className="mono small dim">Three.js Lines</span>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="section section--subtle" aria-labelledby="home-career-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Engineering Track Record</div>
              <h2 id="home-career-heading">11+ years across cloud platforms, WebGL/WASM &amp; systems</h2>
              <p className="muted">
                From building MyRadar&apos;s Pulumi deployment platform and WebGL + WASM 3D
                broadcast Studio to 10B-request/month retail edge reliability and bare-metal BGP
                Kubernetes.
              </p>
            </div>
            <Link to="/experience/" className="btn btn--secondary">
              Interactive Career Timeline →
            </Link>
          </div>

          <div className="grid-3">
            {experience.slice(0, 3).map((role) => (
              <article key={role.id} className="panel">
                <div className="panel__header">
                  <span>{role.company}</span>
                  <span>{role.date}</span>
                </div>
                <h3 className="panel__title">
                  <Link to={`/experience/#${role.id}`}>{role.job}</Link>
                </h3>
                <div className="mono small" style={{ color: "var(--accent)" }}>
                  {role.headlineMetric}
                </div>
                <p className="panel__body">{role.summary}</p>
                <div className="tag-row">
                  {role.stack.slice(0, 4).map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="home-projects-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Platforms, Studio &amp; Consulting</div>
              <h2 id="home-projects-heading">Selected engineering work</h2>
            </div>
            <Link to="/projects/" className="btn btn--ghost">
              All Projects →
            </Link>
          </div>

          <div className="grid-2" style={{ alignItems: "stretch" }}>
            <div style={{ display: "grid", gap: "1.25rem" }}>
              {projects
                .filter((proj) => !proj.featured)
                .slice(0, 2)
                .map((proj) => (
                  <article key={proj.id} className="panel panel--accent">
                    <div className="panel__header">
                      <span>{proj.role}</span>
                      <span className="status-pill status-pill--ok">{proj.status}</span>
                    </div>
                    <h3 className="panel__title">{proj.name}</h3>
                    <p className="panel__body">{proj.summary}</p>
                    <div className="tag-row">
                      {proj.badges.map((b) => (
                        <span key={b} className="tag">
                          {b}
                        </span>
                      ))}
                    </div>
                    <div className="panel__footer">
                      {proj.liveUrl && proj.liveUrl.startsWith("http") ? (
                        <a href={proj.liveUrl} target="_blank" rel="noopener noreferrer">
                          {proj.liveLabel} ↗
                        </a>
                      ) : proj.liveUrl ? (
                        <Link to={proj.liveUrl}>{proj.liveLabel} →</Link>
                      ) : null}
                      <Link to={`/projects/#${proj.id}`} className="muted">
                        Project details →
                      </Link>
                    </div>
                  </article>
                ))}
            </div>

            <div className="panel" style={{ justifyContent: "space-between" }}>
              <div className="panel__header">
                <span>{person.location}</span>
                <span>{person.elevationNote}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "1rem", alignItems: "center" }}>
                <img
                  src={person.portraitImage}
                  alt="David (DJ) Fries hiking in the Colorado Rockies"
                  style={{
                    width: "110px",
                    height: "136px",
                    objectFit: "cover",
                    borderRadius: "var(--radius-md)",
                    border: "1px solid var(--border-strong)",
                  }}
                />
                <div style={{ display: "grid", gap: "0.55rem" }}>
                  <h3 style={{ margin: 0 }}>Hey, I&apos;m DJ.</h3>
                  <p className="small muted">
                    I live in Colorado and spend my time building AWS deployment platforms,
                    WebGL + WASM 3D broadcast &amp; weather graphics, and resilient cloud systems —
                    or getting outside into the mountains with my wife.
                  </p>
                </div>
              </div>
              <div className="btn-group">
                <a href={`mailto:${person.email}`} className="btn btn--primary btn--sm">
                  Email DJ
                </a>
                <Link to="/about/" className="btn btn--secondary btn--sm">
                  About &amp; Contact
                </Link>
                <a href={person.github} target="_blank" rel="noopener noreferrer" className="btn btn--ghost btn--sm">
                  GitHub ↗
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
