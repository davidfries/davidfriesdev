import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const SSR_DIR = path.join(ROOT, ".ssr-dist");

function writeOutFile(relPath, content) {
  const fullPath = path.join(DIST_DIR, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, "utf8");
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function routeToHtmlFile(route) {
  if (route === "/") return "index.html";
  if (route === "/404.html") return "404.html";
  const clean = route.replace(/^\/+/, "").replace(/\/+$/, "");
  return path.join(clean, "index.html");
}

function buildHomeMarkdown(data) {
  const { person, stats, experience, projects } = data;
  return [
    `# ${person.name} (${person.preferredName})`,
    "",
    `> ${person.tagline}`,
    "",
    person.subtitle,
    "",
    `- Location: ${person.location} (${person.coordinates})`,
    `- Email: ${person.email}`,
    `- GitHub: ${person.github}`,
    `- LinkedIn: ${person.linkedin}`,
    `- Consulting: ${person.consultingName} (${person.consultingUrl})`,
    `- Resume PDF: ${person.baseUrl}${person.resumePath}`,
    "",
    "## Scale & Highlights",
    "",
    ...stats.map((s) => `- **${s.label}**: ${s.value} (${s.detail})`),
    "",
    "## Recent Roles",
    "",
    ...experience.slice(0, 3).map((r) => `- **${r.job}** at ${r.company} (${r.date}): ${r.summary}`),
    "",
    "## Featured Projects",
    "",
    ...projects.map((p) => `- **${p.name}**: ${p.summary}`),
    "",
  ].join("\n");
}

function buildSystemsMarkdown(data) {
  const { awsBlueprint, techMatrix } = data;
  return [
    "# AWS Production Infrastructure & Deployment Platform",
    "",
    `## ${awsBlueprint.title} (${awsBlueprint.region} · VPC ${awsBlueprint.vpcCidr})`,
    "",
    awsBlueprint.summary,
    "",
    "### Architecture Components",
    "",
    ...awsBlueprint.nodes.map(
      (n) => `- **${n.name}** (${n.service} · ${n.cidrOrScope}): ${n.summary}`
    ),
    "",
    "## Technology Matrix",
    "",
    ...techMatrix.map((g) => `- **${g.category}**: ${g.items.join(", ")}`),
    "",
  ].join("\n");
}

function buildLabMarkdown() {
  return [
    "# 3D Storm & Weather Visualization Lab — David Fries",
    "",
    "Interactive WebGL2 and Three.js experiments built around real meteorological data and custom GLSL shaders:",
    "",
    '1. **May 9, 2023 Longmont 2"+ Hail Storm** (`/lab/#longmont-hail`): 44 cached historical `KFTG` WSR-88D 0.5° Base Reflectivity (`N0B`) and 27 Storm-Relative Velocity (`N0S`) scans from 03:42Z foothills genesis through 04:20Z hail core ignition, 73 dBZ peak, and 2.00"+ hen-egg hail across Longmont, Erie & Frederick, plus cumulative ground hail swath, tilted 3D updraft & SE upslope inflow, NWS Boulder warnings & LSRs, `KLMO` AWOS METARs, PWAT (`0.80"–1.06"`), and clockwise-veering upper-air wind shear.',
    "2. **3D Atmospheric Particle Studio** (`/lab/#sculptor`): Up to 60,000 GPU particles morphing across a Supercell Mesocyclone, Category-5 Hurricane Eyewall, Colorado Blizzard advection, NEXRAD Doppler Storm Volume, and 250 hPa Jet Stream with live lightning flashes.",
    "3. **3D Wind-Vector & Pressure Swarm** (`/lab/#constellation`): Multi-altitude air-parcel simulation across 1000, 500, and 250 hPa pressure layers connected by dynamic wind-shear lines and steered around a pointer-driven low-pressure cyclone.",
    "",
  ].join("\n");
}

function buildExperienceMarkdown(data) {
  const { experience, certifications, education, achievements, person } = data;
  return [
    `# Experience & Credentials — ${person.name}`,
    "",
    `Printable Resume: ${person.baseUrl}${person.resumePath}`,
    "",
    "## Work History",
    "",
    ...experience.flatMap((r) => [
      `### ${r.job} — ${r.company} (${r.date})`,
      "",
      r.summary,
      "",
      ...r.highlights.map((h) => `- ${h}`),
      "",
      `Stack: ${r.stack.join(", ")}`,
      "",
    ]),
    "## Certifications",
    "",
    ...certifications.map((c) => `- **${c.name}** — ${c.issuer} (${c.date})`),
    "",
    "## Education",
    "",
    ...education.map((e) =>
      `- **${e.degree}** — ${e.school}${e.date ? ` (${e.date})` : ""}${e.concentration ? ` · ${e.concentration}` : ""}`
    ),
    "",
    "## Achievements",
    "",
    ...achievements.map((a) => `- **${a.title}**: ${a.detail}`),
    "",
  ].join("\n");
}

function buildProjectsMarkdown(data) {
  const { projects } = data;
  return [
    "# Projects",
    "",
    ...projects.flatMap((p) => {
      const lines = [`## ${p.name} (${p.status})`, ""];
      if (p.tagline) {
        lines.push(`> ${p.tagline}`, "");
      }
      lines.push(p.summary, "", p.description, "");
      if (p.philosophy) {
        lines.push(`**Philosophy:** ${p.philosophy}`, "");
      }
      if (p.architecture) {
        lines.push(`**Architecture:** ${p.architecture}`, "");
      }
      if (Array.isArray(p.metrics) && p.metrics.length > 0) {
        lines.push(`**Highlights:** ${p.metrics.join(" · ")}`, "");
      }
      lines.push(...p.highlights.map((h) => `- ${h}`));
      if (p.liveUrl) lines.push(`- Live URL: ${p.liveUrl}`);
      if (p.secondaryUrl) lines.push(`- ${p.secondaryLabel || "Resource"}: ${p.secondaryUrl}`);
      if (p.repoUrl) lines.push(`- Repository: ${p.repoUrl}`);
      lines.push("");
      return lines;
    }),
  ].join("\n");
}

function buildAboutMarkdown(data) {
  const { person, techMatrix } = data;
  return [
    `# About & Contact — ${person.name} (${person.preferredName})`,
    "",
    ...person.bio.flatMap((b) => [b, ""]),
    "## Contact",
    "",
    `- Email: ${person.email}`,
    `- GitHub: ${person.github}`,
    `- LinkedIn: ${person.linkedin}`,
    `- Consulting: ${person.consultingUrl}`,
    `- Resume PDF: ${person.baseUrl}${person.resumePath}`,
    "",
    "## Stack",
    "",
    ...techMatrix.map((g) => `- **${g.category}**: ${g.items.join(", ")}`),
    "",
  ].join("\n");
}

function buildLlmsTxt(data) {
  const { person } = data;
  const base = person.baseUrl.replace(/\/+$/, "");
  return [
    `# ${person.name} (${person.preferredName})`,
    "",
    `> ${person.description}`,
    "",
    `- Canonical site: ${base}/`,
    `- Email: ${person.email}`,
    `- GitHub: ${person.github}`,
    `- LinkedIn: ${person.linkedin}`,
    `- Consulting practice: ${person.consultingName} (${person.consultingUrl})`,
    `- Resume PDF: ${base}${person.resumePath}`,
    "",
    "## Shipped Products",
    "",
    "- [Frazil — Agentic DevOps & MicroVM Cloud](https://frazil.dev) (Cloudflare Workers · Frazil Cells Firecracker microVMs · Frazil DB · OCI/npm Registries · Repo Preflight · D1 IaC Ledger · 30 MCP Tools + OAuth 2.1)",
    "  - Philosophy: named for frazil ice — small ice crystals that form in turbulent water and bond into solid cover. Frazil crystallizes durable cloud from small portable primitives, keeps your own cloud with no markup or SSO tax, and exposes one auditable OAuth-secured interface to humans and AI agents.",
    "- [BillTrak 3.0 — Cashflow Intelligence & Hosted MCP](https://billtrak.io) (Next.js 15 · Express 5 + Prisma 7 · Zero-Upload On-Device PDF/CSV · 18-Tool MCP)",
    "",
    "## Key Pages (HTML & Markdown alternates)",
    "",
    `- [Home](${base}/) ([Markdown](${base}/index.md))`,
    `- [AWS Infrastructure Blueprint](${base}/systems/) ([Markdown](${base}/systems.md))`,
    `- [3D Storm & Weather Lab](${base}/lab/) ([Markdown](${base}/lab.md))`,
    `- [Experience & Credentials](${base}/experience/) ([Markdown](${base}/experience.md))`,
    `- [Projects](${base}/projects/) ([Markdown](${base}/projects.md))`,
    `- [About & Contact](${base}/about/) ([Markdown](${base}/about.md))`,
    "",
    "## Machine-Readable Endpoints",
    "",
    `- [Complete Dossier](${base}/llms-full.txt)`,
    `- [Structured Profile JSON](${base}/profile.json)`,
    `- [Sitemap](${base}/sitemap.xml)`,
    "",
  ].join("\n");
}

function buildRobotsTxt(person, aiCrawlers) {
  const base = person.baseUrl.replace(/\/+$/, "");
  return [
    `# ${person.name} — ${base}/`,
    `# Plain-text index: ${base}/llms.txt`,
    `# Full dossier: ${base}/llms-full.txt`,
    "",
    "User-agent: *",
    "Allow: /",
    "",
    ...aiCrawlers.flatMap((bot) => [`User-agent: ${bot}`, "Allow: /", ""]),
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n");
}

function buildSitemapXml(person) {
  const base = person.baseUrl.replace(/\/+$/, "");
  const nowIso = new Date().toISOString();
  const routes = [
    { path: "/", priority: "1.0" },
    { path: "/systems/", priority: "0.9" },
    { path: "/lab/", priority: "0.9" },
    { path: "/experience/", priority: "0.9" },
    { path: "/projects/", priority: "0.8" },
    { path: "/about/", priority: "0.8" },
  ];

  const urlsXml = routes
    .map(
      (r) => `  <url>
    <loc>${escapeXml(`${base}${r.path}`)}</loc>
    <lastmod>${escapeXml(nowIso)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${r.priority}</priority>
  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>
`;
}

async function main() {
  const templateHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
  const entryServerPath = pathToFileURL(path.join(SSR_DIR, "entry-server.js")).href;
  const data = await import(entryServerPath);

  const routes = data.getPrerenderRoutes();
  for (const route of routes) {
    const appHtml = data.render(route);
    const meta = data.getPageMeta(route);
    const headTags = data.renderHeadTagsHtml(meta);
    const finalHtml = templateHtml
      .replace("<!--head-tags-->", headTags)
      .replace("<!--app-html-->", appHtml);

    writeOutFile(routeToHtmlFile(route), finalHtml);
  }

  const markdownPages = [
    { slugPath: "index", content: buildHomeMarkdown(data) },
    { slugPath: "systems", content: buildSystemsMarkdown(data) },
    { slugPath: "lab", content: buildLabMarkdown() },
    { slugPath: "experience", content: buildExperienceMarkdown(data) },
    { slugPath: "projects", content: buildProjectsMarkdown(data) },
    { slugPath: "about", content: buildAboutMarkdown(data) },
  ];

  for (const page of markdownPages) {
    if (page.slugPath === "index") {
      writeOutFile("index.md", page.content);
    } else {
      writeOutFile(`${page.slugPath}.md`, page.content);
      writeOutFile(`${page.slugPath}/index.md`, page.content);
    }
  }

  writeOutFile("llms.txt", buildLlmsTxt(data));
  writeOutFile(
    "llms-full.txt",
    [
      buildHomeMarkdown(data),
      "---",
      buildSystemsMarkdown(data),
      "---",
      buildLabMarkdown(),
      "---",
      buildExperienceMarkdown(data),
      "---",
      buildProjectsMarkdown(data),
      "---",
      buildAboutMarkdown(data),
    ].join("\n")
  );

  writeOutFile(
    "profile.json",
    JSON.stringify(
      {
        person: data.person,
        stats: data.stats,
        disciplines: data.disciplines,
        experience: data.experience,
        awsBlueprint: data.awsBlueprint,
        projects: data.projects,
        certifications: data.certifications,
        education: data.education,
        achievements: data.achievements,
        techMatrix: data.techMatrix,
      },
      null,
      2
    ) + "\n"
  );

  writeOutFile("robots.txt", buildRobotsTxt(data.person, data.aiCrawlers));
  writeOutFile("sitemap.xml", buildSitemapXml(data.person));

  fs.rmSync(SSR_DIR, { recursive: true, force: true });
  console.log(
    `Pre-rendered ${routes.length} HTML routes, ${markdownPages.length} Markdown alternates, and agent discovery suite into dist/.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
