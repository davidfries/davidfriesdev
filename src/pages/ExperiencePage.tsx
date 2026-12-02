import { useState } from "react";
import { CareerTimelineViz } from "../components/viz/CareerTimelineViz";
import {
  achievements,
  certifications,
  disciplines,
  education,
  experience,
  person,
} from "../generated/content";

export function ExperiencePage() {
  const [selectedDiscipline, setSelectedDiscipline] = useState<string | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(experience[0].id);

  const handleJumpRole = (roleId: string) => {
    setSelectedRoleId(roleId);
    const el = document.getElementById(roleId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const activeDisciplineMeta = disciplines.find((d) => d.id === selectedDiscipline) ?? null;

  return (
    <>
      <section className="section section--flush">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">2015 – Present · Career & Credentials</div>
              <h1>Experience</h1>
              <p className="lead">
                Over a decade building cloud platforms, bare-metal Kubernetes, SDN routing fabrics,
                backend APIs, and observability systems.
              </p>
            </div>
            <a
              href={person.resumePath}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--primary"
            >
              Download Resume PDF ↗
            </a>
          </div>

          <CareerTimelineViz
            selectedDiscipline={selectedDiscipline}
            onSelectDiscipline={setSelectedDiscipline}
            selectedRoleId={selectedRoleId}
            onSelectRole={handleJumpRole}
          />

          {activeDisciplineMeta ? (
            <div className="panel panel--accent" style={{ marginBottom: "1.5rem" }}>
              <div className="panel__header">
                <span>Discipline Lens · {activeDisciplineMeta.label}</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setSelectedDiscipline(null)}
                >
                  Show all roles
                </button>
              </div>
              <p className="small muted">{activeDisciplineMeta.summary}</p>
              <div className="tag-row">
                {activeDisciplineMeta.tags.map((t) => (
                  <span key={t} className="tag tag--highlight">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div style={{ display: "grid", gap: "1.25rem" }}>
            {experience.map((role) => {
              const matches =
                !selectedDiscipline || role.disciplines.includes(selectedDiscipline);
              const isHighlighted = selectedRoleId === role.id;

              return (
                <article
                  key={role.id}
                  id={role.id}
                  className={isHighlighted ? "role-card role-card--highlighted" : "role-card"}
                  style={{ opacity: matches ? 1 : 0.48 }}
                >
                  <div className="panel__header">
                    <span>
                      <a href={role.companyUrl} target="_blank" rel="noopener noreferrer">
                        {role.company} ↗
                      </a>
                    </span>
                    <span className="mono">{role.date}</span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: "0.75rem" }}>
                    <h2 style={{ margin: 0, fontSize: "1.4rem" }}>{role.job}</h2>
                    <span className="status-pill status-pill--cyan">{role.headlineMetric}</span>
                  </div>

                  <p className="muted">{role.summary}</p>

                  <ul className="role-card__list">
                    {role.highlights.map((bullet, idx) => (
                      <li key={idx}>{bullet}</li>
                    ))}
                  </ul>

                  <div className="tag-row">
                    {role.stack.map((tech) => (
                      <span key={tech} className="tag">
                        {tech}
                      </span>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section section--subtle" aria-labelledby="credentials-heading">
        <div className="container">
          <div className="section-header">
            <div className="section-header__copy">
              <div className="eyebrow">Verified Background</div>
              <h2 id="credentials-heading">Certifications, Education & Recognition</h2>
            </div>
          </div>

          <div className="grid-3" style={{ marginBottom: "1.5rem" }}>
            {certifications.map((cert) => (
              <article key={cert.code} className="panel panel--accent">
                <div className="panel__header">
                  <span>{cert.issuer}</span>
                  <span className="status-pill status-pill--ok">{cert.code}</span>
                </div>
                <h3 className="panel__title">{cert.name}</h3>
                <div className="mono small dim">Earned {cert.date}</div>
              </article>
            ))}
          </div>

          <div className="grid-2">
            <article className="panel">
              <div className="panel__header">
                <span>Education</span>
                <span>Computer Science & Networking</span>
              </div>
              <div style={{ display: "grid", gap: "1rem" }}>
                {education.map((edu) => (
                  <div
                    key={edu.degree}
                    style={{
                      paddingBottom: "0.85rem",
                      borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <strong>{edu.degree}</strong>
                      {edu.date ? <span className="mono small dim">{edu.date}</span> : null}
                    </div>
                    <div className="small muted">{edu.school}</div>
                    {edu.concentration ? (
                      <div className="mono small" style={{ color: "var(--accent)", marginTop: "0.2rem" }}>
                        {edu.concentration}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </article>

            <article className="panel">
              <div className="panel__header">
                <span>Leadership & Recognition</span>
                <span>Scouting</span>
              </div>
              {achievements.map((item) => (
                <div key={item.title} style={{ display: "grid", gap: "0.45rem" }}>
                  <h3 style={{ margin: 0 }}>{item.title}</h3>
                  <p className="muted">{item.detail}</p>
                </div>
              ))}
              <div className="panel__footer">
                <a href={person.resumePath} target="_blank" rel="noopener noreferrer">
                  View Printable Resume PDF ↗
                </a>
              </div>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
