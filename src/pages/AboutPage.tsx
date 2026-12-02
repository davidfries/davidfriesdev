import { useState } from "react";
import { person, techMatrix } from "../generated/content";

export function AboutPage() {
  const [copied, setCopied] = useState(false);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(person.email);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <>
      <section className="section section--flush">
        <div className="container">
          <div className="eyebrow">
            {person.location} · {person.coordinates}
          </div>
          <h1>About DJ</h1>

          <div className="grid-2" style={{ marginTop: "1.5rem", alignItems: "start" }}>
            <div style={{ display: "grid", gap: "1.15rem" }}>
              {person.bio.map((paragraph, idx) => (
                <p key={idx} className={idx === 0 ? "lead" : "muted"}>
                  {paragraph}
                </p>
              ))}

              <div className="panel panel--accent">
                <div className="panel__header">
                  <span>Direct Channels</span>
                  <span className="status-pill status-pill--ok">Colorado · US Mountain Time</span>
                </div>
                <div className="btn-group">
                  <a href={`mailto:${person.email}`} className="btn btn--primary">
                    Email {person.email}
                  </a>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={handleCopyEmail}
                  >
                    {copied ? "Copied!" : "Copy Email"}
                  </button>
                  <a
                    href={person.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--ghost"
                  >
                    GitHub ↗
                  </a>
                  <a
                    href={person.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--ghost"
                  >
                    LinkedIn ↗
                  </a>
                  <a
                    href={person.consultingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--ghost"
                  >
                    Fries Consulting Services ↗
                  </a>
                </div>
              </div>
            </div>

            <div style={{ display: "grid", gap: "1.25rem" }}>
              <figure className="photo-plate">
                <img
                  src={person.portraitImage}
                  alt="David (DJ) Fries on an alpine trail surrounded by Colorado pines"
                />
                <figcaption className="photo-plate__caption">
                  <span>DJ Fries · Colorado Backcountry</span>
                  <span>{person.coordinates}</span>
                </figcaption>
              </figure>

              <figure className="photo-plate">
                <img
                  src={person.heroImage}
                  alt="Frozen alpine lake beneath jagged peaks in Rocky Mountain National Park, Colorado"
                  loading="lazy"
                />
                <figcaption className="photo-plate__caption">
                  <span>Alpine Lake & Peaks · Colorado</span>
                  <span>Inspiration for the 3D Topo Shader</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--subtle" aria-labelledby="about-stack-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Toolbox</div>
              <h2 id="about-stack-heading">Technologies across cloud, systems & graphics</h2>
            </div>
          </div>

          <div className="grid-3">
            {techMatrix.map((group) => (
              <article key={group.category} className="panel">
                <div className="panel__header">
                  <span>{group.category}</span>
                </div>
                <div className="tag-row">
                  {group.items.map((item) => (
                    <span key={item} className="tag">
                      {item}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
