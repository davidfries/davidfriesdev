import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { person } from "../generated/content";
import { CommandPalette } from "./CommandPalette";
import { ThemeToggle } from "./ThemeToggle";

interface LayoutProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "Home", end: true },
  { to: "/systems/", label: "Systems", end: false },
  { to: "/lab/", label: "3D Lab", end: false },
  { to: "/experience/", label: "Experience", end: false },
  { to: "/projects/", label: "Projects", end: false },
  { to: "/about/", label: "About", end: false },
];

export function Layout({ children }: LayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <header className="site-header">
        <div className="container site-header__inner">
          <Link to="/" className="brand-link" onClick={() => setMenuOpen(false)}>
            <span className="brand-mark" aria-hidden="true">
              DF
            </span>
            <span className="brand-text">davidfries.dev</span>
            <span className="brand-coords">{person.coordinates}</span>
          </Link>

          <nav className="site-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  isActive ? "site-nav__link site-nav__link--active" : "site-nav__link"
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette (Cmd+K)"
            >
              <span className="cmd-btn__label">Search</span>
              <span className="kbd-hint">⌘K</span>
            </button>
            <ThemeToggle />
            <button
              type="button"
              className="icon-btn mobile-menu-btn"
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <span>{menuOpen ? "✕" : "☰"}</span>
              <span>Menu</span>
            </button>
          </div>
        </div>

        <nav
          id="mobile-nav-drawer"
          className={menuOpen ? "mobile-drawer mobile-drawer--open" : "mobile-drawer"}
          aria-label="Mobile navigation"
        >
          <div className="container mobile-drawer__list">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  isActive ? "site-nav__link site-nav__link--active" : "site-nav__link"
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      <main id="main-content">{children}</main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div className="footer-heading">
                {person.name} ({person.preferredName}) · {person.location}
              </div>
              <p className="small muted" style={{ maxWidth: "46ch" }}>
                Senior DevOps & Systems Engineer building cloud-native platforms, bare-metal
                Kubernetes, software-defined networking, observability stacks, and interactive 3D
                GPU graphics.
              </p>
              <p className="small" style={{ marginTop: "0.75rem" }}>
                <a href={`mailto:${person.email}`}>{person.email}</a>
                {" · "}
                <a href={person.github} target="_blank" rel="noopener noreferrer">
                  GitHub
                </a>
                {" · "}
                <a href={person.linkedin} target="_blank" rel="noopener noreferrer">
                  LinkedIn
                </a>
                {" · "}
                <a href={person.consultingUrl} target="_blank" rel="noopener noreferrer">
                  Consulting
                </a>
              </p>
            </div>

            <div>
              <div className="footer-heading">Explore</div>
              <ul className="footer-links">
                <li>
                  <Link to="/">Home · 3D Particle Hero</Link>
                </li>
                <li>
                  <Link to="/systems/">AWS Infrastructure Blueprint</Link>
                </li>
                <li>
                  <Link to="/lab/">3D Weather &amp; Longmont Hail Lab</Link>
                </li>
                <li>
                  <Link to="/experience/">Career Timeline & Credentials</Link>
                </li>
                <li>
                  <Link to="/projects/">Projects & Platforms</Link>
                </li>
                <li>
                  <Link to="/about/">About & Contact</Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="footer-heading">Artifacts & Edge Stack</div>
              <ul className="footer-links">
                <li>
                  <a href="https://frazil.dev" target="_blank" rel="noopener noreferrer">
                    Frazil (frazil.dev)
                  </a>
                </li>
                <li>
                  <a href="https://billtrak.io" target="_blank" rel="noopener noreferrer">
                    BillTrak 3.0 (billtrak.io)
                  </a>
                </li>
                <li>
                  <a href={person.resumePath} target="_blank" rel="noopener noreferrer">
                    Resume PDF
                  </a>
                </li>
                <li>
                  <Link to="/lab/#longmont-hail">Longmont 2&quot;+ Hail 3D Data</Link>
                </li>
                <li>
                  <a href={person.consultingUrl} target="_blank" rel="noopener noreferrer">
                    Fries Consulting Services
                  </a>
                </li>
                <li>
                  <span className="mono small dim">React + Three.js · B2 + Cloudflare Edge</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>
              © {new Date().getFullYear()} {person.name} · {person.coordinates}
            </span>
            <div className="machine-links" aria-label="Machine-readable endpoints">
              <span>Machine-readable:</span>
              <a href="/llms.txt">llms.txt</a>
              <a href="/llms-full.txt">llms-full.txt</a>
              <a href="/profile.json">profile.json</a>
              <a href="/sitemap.xml">sitemap.xml</a>
            </div>
          </div>
        </div>
      </footer>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
