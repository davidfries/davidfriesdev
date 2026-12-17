import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { person } from "../generated/content";
import { applyThemeMode } from "./ThemeToggle";
import { getThemeMode } from "./viz/vizUtils";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteAction {
  id: string;
  title: string;
  group: string;
  keywords: string;
  run: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo<PaletteAction[]>(() => [
    {
      id: "nav-home",
      title: "Home · 3D Particle Hero & Overview",
      group: "Route",
      keywords: "home overview hero 3d particle",
      run: () => {
        navigate("/");
        onClose();
      },
    },
    {
      id: "nav-systems",
      title: "Systems · AWS Production & Pulumi Blueprint",
      group: "Route",
      keywords: "systems aws vpc ecs fargate ec2 rds s3 sqs pulumi cloudfront route53 grafana",
      run: () => {
        navigate("/systems/");
        onClose();
      },
    },
    {
      id: "nav-lab-longmont",
      title: 'Lab · May 9, 2023 Longmont 2"+ Hail Storm (Real KFTG)',
      group: "3D Lab",
      keywords: "lab longmont hail storm colorado kftg nexrad doppler radar srm metar klmo 2 inch",
      run: () => {
        navigate("/lab/#longmont-hail");
        onClose();
      },
    },
    {
      id: "nav-lab-sculptor",
      title: "Lab · 3D Atmospheric Particle Studio (60k Vertices)",
      group: "3D Lab",
      keywords: "lab 3d weather shader glsl supercell hurricane blizzard doppler jet stream",
      run: () => {
        navigate("/lab/#sculptor");
        onClose();
      },
    },
    {
      id: "nav-lab-constellation",
      title: "Lab · 3D Wind-Vector & Pressure Swarm",
      group: "3D Lab",
      keywords: "lab wind pressure cyclone boids swarm 3d constellation",
      run: () => {
        navigate("/lab/#constellation");
        onClose();
      },
    },
    {
      id: "nav-experience",
      title: "Experience · Timeline, Radar & Credentials",
      group: "Route",
      keywords: "experience resume career myradar studio webgl wasm pulumi homedepot stateless aws",
      run: () => {
        navigate("/experience/");
        onClose();
      },
    },
    {
      id: "nav-projects",
      title: "Projects · Frazil, BillTrak 3.0, MyRadar Studio & Platforms",
      group: "Route",
      keywords: "projects frazil billtrak mcp agentic myradar studio webgl wasm pulumi deployment platform fries consulting",
      run: () => {
        navigate("/projects/");
        onClose();
      },
    },
    {
      id: "proj-frazil",
      title: "Project · Frazil (Agentic DevOps & MicroVM Cloud)",
      group: "Project",
      keywords: "frazil frazil.dev devops agentic devopsagentic cloudflare workers mcp iac opentofu preflight firecracker microvm oauth",
      run: () => {
        navigate("/projects/#frazil");
        onClose();
      },
    },
    {
      id: "proj-billtrak",
      title: "Project · BillTrak 3.0 (Cashflow Intelligence & 18-Tool MCP)",
      group: "Project",
      keywords: "billtrak cashflow debt fintech mcp oauth pkce cimd nextjs echarts prisma",
      run: () => {
        navigate("/projects/#billtrak");
        onClose();
      },
    },
    {
      id: "nav-about",
      title: "About & Contact · Colorado Field Notes",
      group: "Route",
      keywords: "about contact email colorado photo",
      run: () => {
        navigate("/about/");
        onClose();
      },
    },
    {
      id: "action-theme",
      title: "Toggle Dark / Light Theme",
      group: "Action",
      keywords: "theme dark light mode colors",
      run: () => {
        const next = getThemeMode() === "dark" ? "light" : "dark";
        applyThemeMode(next);
        onClose();
      },
    },
    {
      id: "action-email",
      title: `Copy Email (${person.email})`,
      group: "Action",
      keywords: "copy email mail contact",
      run: async () => {
        try {
          await navigator.clipboard.writeText(person.email);
          setCopiedNotice(true);
          setTimeout(() => {
            setCopiedNotice(false);
            onClose();
          }, 600);
        } catch {
          onClose();
        }
      },
    },
    {
      id: "action-resume",
      title: "Open Resume PDF (/resume.pdf)",
      group: "Document",
      keywords: "resume pdf cv download",
      run: () => {
        window.open(person.resumePath, "_blank", "noopener,noreferrer");
        onClose();
      },
    },
    {
      id: "action-llms",
      title: "Inspect /llms.txt Machine Profile",
      group: "Discovery",
      keywords: "llms txt markdown agent json",
      run: () => {
        window.open("/llms.txt", "_blank", "noopener,noreferrer");
        onClose();
      },
    },
  ], [navigate, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        a.keywords.includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter" && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-dialog">
        <div className="cmd-input-wrap">
          <span className="mono small" style={{ color: "var(--accent)" }}>
            ❯
          </span>
          <input
            ref={inputRef}
            type="text"
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to routes, 3D shaders, topologies, or actions..."
            aria-label="Filter commands"
          />
          <span className="kbd-hint">ESC</span>
        </div>

        <div className="cmd-list" role="listbox">
          {copiedNotice ? (
            <div className="cmd-item cmd-item--active">
              <span className="cmd-item__title">Copied {person.email} to clipboard</span>
              <span className="cmd-item__group">Done</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="small muted" style={{ padding: "1rem" }}>
              No matching commands for “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={idx === activeIndex ? "cmd-item cmd-item--active" : "cmd-item"}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={item.run}
              >
                <span className="cmd-item__title">{item.title}</span>
                <span className="cmd-item__group">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
