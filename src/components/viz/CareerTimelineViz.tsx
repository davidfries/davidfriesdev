import { useMemo } from "react";
import { certifications, disciplines, experience } from "../../generated/content";

interface CareerTimelineVizProps {
  selectedDiscipline: string | null;
  onSelectDiscipline: (id: string | null) => void;
  selectedRoleId: string | null;
  onSelectRole: (id: string) => void;
}

const TIMELINE_START = 2015 + 4 / 12; // May 2015
const TIMELINE_END = 2026 + 11 / 12; // Nov 2026

function toFracYear(year: number, month: number): number {
  return year + (month - 1) / 12;
}

export function CareerTimelineViz({
  selectedDiscipline,
  onSelectDiscipline,
  selectedRoleId,
  onSelectRole,
}: CareerTimelineVizProps) {
  const span = TIMELINE_END - TIMELINE_START;

  const radarGeometry = useMemo(() => {
    const cx = 150;
    const cy = 148;
    const maxR = 98;
    const n = disciplines.length;

    const ringRadii = [0.33, 0.66, 1.0].map((factor) => {
      const pts = disciplines.map((_, i) => {
        const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
        return `${(cx + Math.cos(ang) * maxR * factor).toFixed(1)},${(cy + Math.sin(ang) * maxR * factor).toFixed(1)}`;
      });
      return pts.join(" ");
    });

    const dataPts = disciplines.map((d, i) => {
      const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      const r = (d.score / 100) * maxR;
      return {
        ...d,
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r,
        axisX: cx + Math.cos(ang) * maxR,
        axisY: cy + Math.sin(ang) * maxR,
        labelX: cx + Math.cos(ang) * (maxR + 25),
        labelY: cy + Math.sin(ang) * (maxR + 20),
      };
    });

    const polyPoints = dataPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    return { cx, cy, ringRadii, dataPts, polyPoints };
  }, []);

  return (
    <div className="career-viz-grid">
      <section className="panel" aria-label="2015 to 2026 Career Timeline">
        <div className="panel__header">
          <span>Career Span · 2015 – Present</span>
          <span>Click a bar or radar axis to filter</span>
        </div>

        <div className="gantt-list">
          {experience.map((role) => {
            const start = toFracYear(role.startYear, role.startMonth);
            const end =
              role.endYear && role.endMonth
                ? toFracYear(role.endYear, role.endMonth)
                : TIMELINE_END;
            const leftPct = ((start - TIMELINE_START) / span) * 100;
            const widthPct = Math.max(2.6, ((end - start) / span) * 100);
            const matchesFilter =
              !selectedDiscipline || role.disciplines.includes(selectedDiscipline);
            const isSelected = selectedRoleId === role.id;

            return (
              <div key={role.id} className="gantt-row">
                <div className="gantt-row__meta">
                  <span>
                    <strong style={{ color: "var(--ink)" }}>{role.company}</strong>{" "}
                    <span className="muted">· {role.job}</span>
                  </span>
                  <span className="mono small dim">{role.date}</span>
                </div>
                <div className="gantt-track">
                  <button
                    type="button"
                    className={[
                      "gantt-bar",
                      isSelected ? "gantt-bar--active" : "",
                      !matchesFilter ? "gantt-bar--dimmed" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={{
                      left: `${leftPct.toFixed(2)}%`,
                      width: `${widthPct.toFixed(2)}%`,
                    }}
                    onClick={() => onSelectRole(role.id)}
                    aria-label={`Jump to ${role.job} at ${role.company}`}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="gantt-axis">
          <span>2015</span>
          <span>2017 · CPCC A.S.</span>
          <span>2020 · UNCC B.S.</span>
          <span>2022 · {certifications.length}× AWS</span>
          <span>2024 – Present</span>
        </div>
      </section>

      <section className="panel" aria-label="Engineering discipline radar">
        <div className="panel__header">
          <span>Engineering Discipline Radar</span>
          {selectedDiscipline ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => onSelectDiscipline(null)}
            >
              Clear filter
            </button>
          ) : (
            <span>6 Core Axes</span>
          )}
        </div>

        <svg
          viewBox="0 0 300 296"
          role="img"
          aria-label="Six-axis radar chart showing depth across Cloud & IaC, Kubernetes & Bare-Metal, SDN & Networking, Observability & Viz, Backend & APIs, and Systems & CI/CD"
          style={{ width: "100%", maxWidth: "330px", marginInline: "auto" }}
        >
          {radarGeometry.ringRadii.map((pts, idx) => (
            <polygon
              key={idx}
              points={pts}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.18}
              strokeWidth={1}
            />
          ))}

          {radarGeometry.dataPts.map((pt) => (
            <line
              key={`axis-${pt.id}`}
              x1={radarGeometry.cx}
              y1={radarGeometry.cy}
              x2={pt.axisX}
              y2={pt.axisY}
              stroke="currentColor"
              strokeOpacity={0.16}
              strokeWidth={1}
            />
          ))}

          <polygon
            points={radarGeometry.polyPoints}
            fill="var(--accent)"
            fillOpacity={0.22}
            stroke="var(--accent)"
            strokeWidth={2}
          />

          {radarGeometry.dataPts.map((pt) => {
            const active = selectedDiscipline === pt.id;
            return (
              <g
                key={pt.id}
                style={{ cursor: "pointer" }}
                onClick={() => onSelectDiscipline(active ? null : pt.id)}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={active ? 6 : 4.2}
                  fill={active ? "var(--amber)" : "var(--accent)"}
                  stroke="var(--bg-surface)"
                  strokeWidth={1.5}
                />
                <text
                  x={pt.labelX}
                  y={pt.labelY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={active ? "var(--accent)" : "var(--ink-secondary)"}
                  fontSize="10.5"
                  fontFamily="var(--font-mono)"
                  fontWeight={active ? 600 : 500}
                >
                  {pt.shortLabel}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="pill-group" style={{ justifyContent: "center" }}>
          {disciplines.map((d) => (
            <button
              key={d.id}
              type="button"
              className={selectedDiscipline === d.id ? "pill pill--active" : "pill"}
              onClick={() => onSelectDiscipline(selectedDiscipline === d.id ? null : d.id)}
            >
              {d.shortLabel}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
