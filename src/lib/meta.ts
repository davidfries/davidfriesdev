import { certifications, education, person, techMatrix } from "../generated/content";

export interface PageMeta {
  path: string;
  title: string;
  description: string;
  canonicalUrl: string;
  markdownUrl: string;
  ogType: "website" | "profile";
  ogImage: string;
  robots?: string;
  jsonLd: Record<string, unknown>;
}

function absUrl(relPath: string): string {
  const base = person.baseUrl.replace(/\/+$/, "");
  if (relPath.startsWith("http://") || relPath.startsWith("https://")) {
    return relPath;
  }
  const clean = relPath.startsWith("/") ? relPath : `/${relPath}`;
  return `${base}${clean}`;
}

function normalizePath(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  const clean = pathname.split("?")[0].split("#")[0];
  if (clean.endsWith(".html")) return clean;
  return clean.endsWith("/") ? clean : `${clean}/`;
}

export function getMarkdownPathForRoute(routePath: string): string {
  const normalized = normalizePath(routePath);
  if (normalized === "/" || normalized === "/404.html") return "/index.md";
  return `${normalized.replace(/\/+$/, "")}.md`;
}

function buildPersonAndWebsiteNodes() {
  const personId = `${absUrl("/")}#person`;
  const siteId = `${absUrl("/")}#website`;

  const knowsAbout = techMatrix.flatMap((g) => g.items);

  const personNode = {
    "@type": "Person",
    "@id": personId,
    name: person.name,
    alternateName: person.preferredName,
    jobTitle: person.title,
    url: absUrl("/"),
    image: absUrl(person.portraitImage),
    email: `mailto:${person.email}`,
    homeLocation: {
      "@type": "Place",
      name: person.location,
    },
    sameAs: [
      person.github,
      person.linkedin,
      person.consultingUrl,
      "https://frazil.dev",
      "https://billtrak.io",
    ],
    worksFor: {
      "@type": "Organization",
      name: "MyRadar",
      url: "https://myradar.com",
    },
    alumniOf: education.map((edu) => ({
      "@type": "CollegeOrUniversity",
      name: edu.school,
    })),
    hasCredential: certifications.map((c) => ({
      "@type": "EducationalOccupationalCredential",
      name: c.name,
      recognizedBy: {
        "@type": "Organization",
        name: c.issuer,
      },
    })),
    knowsAbout,
  };

  const websiteNode = {
    "@type": "WebSite",
    "@id": siteId,
    url: absUrl("/"),
    name: `${person.name} — ${person.title}`,
    description: person.description,
    author: { "@id": personId },
    inLanguage: person.language,
  };

  return { personId, siteId, personNode, websiteNode };
}

function buildBreadcrumbList(items: Array<{ name: string; path: string }>) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: absUrl(item.path),
    })),
  };
}

export function getPageMeta(rawPathname: string): PageMeta {
  const path = normalizePath(rawPathname);
  const { personId, siteId, personNode, websiteNode } = buildPersonAndWebsiteNodes();
  const graph: Array<Record<string, unknown>> = [personNode, websiteNode];
  const ogImage = absUrl(person.heroImage);

  if (path === "/") {
    const url = absUrl("/");
    graph.push({
      "@type": "ProfilePage",
      "@id": url,
      url,
      name: `${person.name} — DevOps, Infrastructure & 3D Graphics`,
      description: person.description,
      isPartOf: { "@id": siteId },
      mainEntity: { "@id": personId },
      inLanguage: person.language,
    });

    return {
      path,
      title: `${person.name} (${person.preferredName}) — DevOps, Infrastructure & 3D Graphics`,
      description: person.description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/")),
      ogType: "profile",
      ogImage,
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  if (path === "/systems/") {
    const url = absUrl("/systems/");
    const description =
      "High-detail AWS Multi-AZ VPC infrastructure and Pulumi Automation API self-service deployment platform blueprint engineered by David Fries across ECS Fargate, EC2, RDS, S3, SQS, CloudFront, and Grafana Cloud.";
    graph.push(
      buildBreadcrumbList([
        { name: "Home", path: "/" },
        { name: "AWS Infrastructure", path: "/systems/" },
      ])
    );
    graph.push({
      "@type": "WebPage",
      "@id": url,
      url,
      name: "AWS Infrastructure & Deployment Platform",
      description,
      isPartOf: { "@id": siteId },
      about: { "@id": personId },
      inLanguage: person.language,
    });
    return {
      path,
      title: `AWS Infrastructure Blueprint — ${person.name}`,
      description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/systems/")),
      ogType: "website",
      ogImage,
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  if (path === "/lab/") {
    const url = absUrl("/lab/");
    const description =
      'Real-data 3D WebGL2 NEXRAD weather visualization of the May 9, 2023 Longmont, CO 2"+ Hail Storm (cached KFTG reflectivity & velocity, 04:20Z hail core progression, NWS Boulder warnings & 2.00" LSRs, and KLMO METARs) plus 60k-particle atmospheric shaders.';
    graph.push(
      buildBreadcrumbList([
        { name: "Home", path: "/" },
        { name: "3D Weather Lab", path: "/lab/" },
      ])
    );
    graph.push({
      "@type": "WebApplication",
      "@id": `${url}#studio`,
      name: "davidfries.dev Real-Data 3D Storm & Particle Lab",
      url,
      applicationCategory: "GraphicsApplication",
      operatingSystem: "Any",
      isAccessibleForFree: true,
      description,
      author: { "@id": personId },
    });
    return {
      path,
      title: `3D Storm & Weather Lab — ${person.name}`,
      description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/lab/")),
      ogType: "website",
      ogImage,
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  if (path === "/experience/") {
    const url = absUrl("/experience/");
    const description =
      "Over 11 years of experience spanning MyRadar (deployment platform & WebGL/WASM 3D broadcast Studio), The Home Depot (10B req/mo 99.99995% SLA), Stateless, Blue Sentry Cloud, and US Greenfiber, plus 3× AWS certifications.";
    graph.push(
      buildBreadcrumbList([
        { name: "Home", path: "/" },
        { name: "Experience", path: "/experience/" },
      ])
    );
    graph.push({
      "@type": "WebPage",
      "@id": url,
      url,
      name: "Experience & Credentials",
      description,
      isPartOf: { "@id": siteId },
      about: { "@id": personId },
      inLanguage: person.language,
    });
    return {
      path,
      title: `Experience & Credentials — ${person.name}`,
      description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/experience/")),
      ogType: "website",
      ogImage,
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  if (path === "/projects/") {
    const url = absUrl("/projects/");
    const description =
      "Engineering work and shipped products by David Fries including Frazil (frazil.dev agentic DevOps & microVM cloud), BillTrak 3.0 (billtrak.io cashflow intelligence & 18-tool hosted MCP), MyRadar 3D Weather Studio (WebGL + WASM), Self-Service AWS & Pulumi Deployment Platform, and Fries Consulting Services.";
    graph.push(
      buildBreadcrumbList([
        { name: "Home", path: "/" },
        { name: "Projects", path: "/projects/" },
      ])
    );
    graph.push({
      "@type": "CollectionPage",
      "@id": url,
      url,
      name: "Projects",
      description,
      isPartOf: { "@id": siteId },
      about: { "@id": personId },
      inLanguage: person.language,
    });
    graph.push(
      {
        "@type": "SoftwareApplication",
        "@id": "https://frazil.dev/#app",
        name: "Frazil — Agentic DevOps & MicroVM Cloud",
        url: "https://frazil.dev",
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Any",
        description:
          "Minimalist, barometric DevOps cloud on Cloudflare Workers — named for frazil ice — with Frazil Cells Firecracker microVMs, Frazil DB SQLite/libSQL, OCI & scoped npm registries, a Repo Preflight Engine, D1 IaC Resource Ledger, OpenTofu HCL export, multi-cloud BYOC adapters, and 30 audited MCP tools over OAuth 2.1.",
        author: { "@id": personId },
      },
      {
        "@type": "SoftwareApplication",
        "@id": "https://billtrak.io/#app",
        name: "BillTrak 3.0 — Cashflow Intelligence & Hosted MCP Platform",
        url: "https://billtrak.io",
        applicationCategory: "FinanceApplication",
        operatingSystem: "Any",
        description:
          "Deterministic 365-day cashflow forecasting, cashflow-aware credit card debt payoff planning, 100% on-device bank PDF/CSV parsing, and an 18-tool hosted Streamable HTTP MCP server with OAuth 2.1 + PKCE.",
        author: { "@id": personId },
      }
    );
    return {
      path,
      title: `Projects — ${person.name}`,
      description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/projects/")),
      ogType: "website",
      ogImage,
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  if (path === "/about/") {
    const url = absUrl("/about/");
    const description =
      "About David (DJ) Fries in Colorado — systems architecture, open-source cloud tooling, Colorado outdoor adventures, technology matrix, and direct contact links.";
    graph.push(
      buildBreadcrumbList([
        { name: "Home", path: "/" },
        { name: "About & Contact", path: "/about/" },
      ])
    );
    graph.push({
      "@type": "AboutPage",
      "@id": url,
      url,
      name: `About & Contact — ${person.name}`,
      description,
      isPartOf: { "@id": siteId },
      mainEntity: { "@id": personId },
      inLanguage: person.language,
    });
    return {
      path,
      title: `About & Contact — ${person.name}`,
      description,
      canonicalUrl: url,
      markdownUrl: absUrl(getMarkdownPathForRoute("/about/")),
      ogType: "profile",
      ogImage: absUrl(person.portraitImage),
      jsonLd: { "@context": "https://schema.org", "@graph": graph },
    };
  }

  const notFoundUrl = absUrl("/404.html");
  graph.push({
    "@type": "WebPage",
    "@id": notFoundUrl,
    url: notFoundUrl,
    name: "Page Not Found",
    description: "Requested page was not found.",
    isPartOf: { "@id": siteId },
    inLanguage: person.language,
  });
  return {
    path: "/404.html",
    title: `Page Not Found — ${person.name}`,
    description: "The requested page could not be found on davidfries.dev.",
    canonicalUrl: notFoundUrl,
    markdownUrl: absUrl("/index.md"),
    ogType: "website",
    ogImage,
    robots: "noindex, nofollow",
    jsonLd: { "@context": "https://schema.org", "@graph": graph },
  };
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function renderHeadTagsHtml(meta: PageMeta): string {
  const tags: string[] = [
    `<title>${escapeAttr(meta.title)}</title>`,
    `<meta name="description" content="${escapeAttr(meta.description)}" />`,
    meta.robots ? `<meta name="robots" content="${escapeAttr(meta.robots)}" />` : "",
    `<link rel="canonical" href="${escapeAttr(meta.canonicalUrl)}" />`,
    `<link rel="alternate" type="text/markdown" href="${escapeAttr(meta.markdownUrl)}" />`,
    `<link rel="describedby" type="text/plain" href="${escapeAttr(absUrl("/llms.txt"))}" />`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:type" content="${meta.ogType}" />`,
    `<meta property="og:url" content="${escapeAttr(meta.canonicalUrl)}" />`,
    `<meta property="og:site_name" content="${escapeAttr(person.name)}" />`,
    `<meta property="og:image" content="${escapeAttr(meta.ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeAttr(meta.ogImage)}" />`,
    `<script id="df-jsonld" type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c")}</script>`,
  ];

  return tags.filter(Boolean).join("\n    ");
}
