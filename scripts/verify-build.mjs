import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { prefersMarkdown, resolveB2Target, handleRequest } from "../cloudflare/worker.js";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");

function readDist(relPath) {
  const fullPath = path.join(DIST, relPath);
  assert.ok(fs.existsSync(fullPath), `Missing expected dist file: ${relPath}`);
  return fs.readFileSync(fullPath, "utf8");
}

function extractJsonLd(html, relPath) {
  const match = html.match(/<script id="df-jsonld" type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, `Missing #df-jsonld script in ${relPath}`);
  const parsed = JSON.parse(match[1].replace(/\\u003c/g, "<"));
  assert.ok(Array.isArray(parsed["@graph"]), `Expected @graph array in JSON-LD of ${relPath}`);
  return parsed["@graph"];
}

function verifyHtmlRoutes() {
  const routes = [
    { file: "index.html", types: ["ProfilePage"] },
    { file: "systems/index.html", types: ["WebPage", "BreadcrumbList"] },
    { file: "lab/index.html", types: ["WebApplication", "BreadcrumbList"] },
    { file: "experience/index.html", types: ["WebPage", "BreadcrumbList"] },
    { file: "projects/index.html", types: ["CollectionPage", "BreadcrumbList"] },
    { file: "about/index.html", types: ["AboutPage", "BreadcrumbList"] },
  ];

  const titles = new Set();

  for (const route of routes) {
    const html = readDist(route.file);
    assert.ok(!html.includes("<!--app-html-->"), `Unreplaced <!--app-html--> in ${route.file}`);
    assert.ok(!html.includes("<!--head-tags-->"), `Unreplaced <!--head-tags--> in ${route.file}`);
    assert.ok(!html.toLowerCase().includes("hooky"), `Unexpected Hooky reference found in ${route.file}`);

    const rootMatch = html.match(/<div id="root">([\s\S]*?)<\/div>\s*<\/body>/);
    assert.ok(rootMatch && rootMatch[1].trim().length > 200, `Empty #root markup in ${route.file}`);

    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    assert.ok(titleMatch, `Missing <title> in ${route.file}`);
    assert.ok(!titles.has(titleMatch[1]), `Duplicate title "${titleMatch[1]}" on ${route.file}`);
    titles.add(titleMatch[1]);

    assert.match(html, /<meta name="description" content="[^"]+"/, `Missing description in ${route.file}`);
    assert.match(html, /<link rel="canonical" href="https:\/\/davidfries\.dev\/[^"]*"/, `Missing canonical in ${route.file}`);
    assert.match(html, /<link rel="alternate" type="text\/markdown" href="https:\/\/davidfries\.dev\/[^"]+\.md"/, `Missing markdown alternate in ${route.file}`);

    const graph = extractJsonLd(html, route.file);
    const graphTypes = new Set(
      graph.flatMap((node) => (Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]]))
    );
    assert.ok(graphTypes.has("Person"), `Missing Person in ${route.file}`);
    assert.ok(graphTypes.has("WebSite"), `Missing WebSite in ${route.file}`);
    for (const expectedType of route.types) {
      assert.ok(graphTypes.has(expectedType), `Missing JSON-LD @type=${expectedType} in ${route.file}`);
    }
  }

  const notFoundHtml = readDist("404.html");
  assert.ok(notFoundHtml.includes("Signal lost on this route"), "Missing 404 page content");

  const homeHtml = readDist("index.html");
  assert.ok(homeHtml.includes("Frazil") && homeHtml.includes("frazil.dev"), "Home HTML must showcase Frazil");
  assert.ok(homeHtml.includes("BillTrak") && homeHtml.includes("billtrak.io"), "Home HTML must showcase BillTrak");

  const projectsHtml = readDist("projects/index.html");
  assert.ok(projectsHtml.includes("Frazil") && projectsHtml.includes("frazil.dev"), "Projects HTML must showcase Frazil");
  assert.ok(projectsHtml.includes("BillTrak") && projectsHtml.includes("billtrak.io"), "Projects HTML must showcase BillTrak");
}

function verifyDiscoveryAndAssets() {
  const llms = readDist("llms.txt");
  assert.ok(llms.includes("David Fries"));
  assert.ok(llms.includes("/llms-full.txt"));
  assert.ok(llms.includes("/profile.json"));
  assert.ok(llms.includes("frazil.dev"), "llms.txt must link Frazil");
  assert.ok(llms.includes("billtrak.io"), "llms.txt must link BillTrak");

  const llmsFull = readDist("llms-full.txt");
  assert.ok(llmsFull.includes("MyRadar"));
  assert.ok(llmsFull.includes("The Home Depot"));
  assert.ok(!llmsFull.toLowerCase().includes("hooky"), "llms-full.txt still references Hooky");
  assert.ok(llmsFull.includes("WebGL"), "llms-full.txt should highlight WebGL studio work");
  assert.ok(llmsFull.includes("WASM"), "llms-full.txt should highlight WASM studio work");
  assert.ok(llmsFull.includes("Frazil") && llmsFull.includes("frazil.dev") && llmsFull.includes("frazil ice"), "llms-full.txt must include Frazil and its philosophy");
  assert.ok(llmsFull.includes("BillTrak") && llmsFull.includes("billtrak.io"), "llms-full.txt must include BillTrak");

  const projectsMd = readDist("projects.md");
  assert.ok(projectsMd.includes("Frazil") && projectsMd.includes("frazil.dev") && projectsMd.includes("Philosophy"), "projects.md must include Frazil and its philosophy");
  assert.ok(projectsMd.includes("BillTrak") && projectsMd.includes("billtrak.io"), "projects.md must include BillTrak");

  const profileJson = JSON.parse(readDist("profile.json"));
  assert.ok(!JSON.stringify(profileJson).toLowerCase().includes("hooky"), "profile.json still references Hooky");
  assert.equal(profileJson.experience.length, 5);
  assert.ok(profileJson.projects.length >= 6, "Expected >= 6 projects including Frazil and BillTrak");
  assert.ok(profileJson.projects.some((p) => p.id === "frazil" && p.liveUrl === "https://frazil.dev" && p.philosophy), "profile.json missing frazil project or philosophy");
  assert.ok(!JSON.stringify(profileJson).includes("slipstream.davidfries.dev"), "profile.json still references slipstream.davidfries.dev");
  assert.ok(profileJson.projects.some((p) => p.id === "billtrak"), "profile.json missing billtrak project");
  assert.ok(profileJson.awsBlueprint.nodes.length >= 16, "Expected >= 16 high-detail AWS blueprint nodes");
  const myradarHighlights = profileJson.experience[0].highlights.join(" ");
  assert.ok(myradarHighlights.includes("WebGL") && myradarHighlights.includes("WASM"), "MyRadar experience must highlight WebGL & WASM");
  assert.equal(profileJson.certifications.length, 3);

  const robots = readDist("robots.txt");
  assert.ok(robots.includes("Allow: /"));
  assert.ok(robots.includes("Sitemap: https://davidfries.dev/sitemap.xml"));

  const sitemap = readDist("sitemap.xml");
  for (const r of ["/", "/systems/", "/lab/", "/experience/", "/projects/", "/about/"]) {
    assert.ok(sitemap.includes(`https://davidfries.dev${r}`), `Missing ${r} in sitemap.xml`);
  }

  assert.ok(readDist("index.md").length > 150);
  for (const slug of ["systems", "lab", "experience", "projects", "about"]) {
    const flat = readDist(`${slug}.md`);
    const nested = readDist(`${slug}/index.md`);
    assert.ok(flat.length > 80, `Empty ${slug}.md`);
    assert.equal(flat, nested, `Mismatch between ${slug}.md and ${slug}/index.md`);
  }

  for (const asset of [
    "favicon.svg",
    "resume.pdf",
    "images/hero.JPG",
    "images/me.jpg",
    "images/favicon-32x32.png",
  ]) {
    const full = path.join(DIST, asset);
    assert.ok(fs.existsSync(full), `Missing static asset dist/${asset}`);
    assert.ok(fs.statSync(full).size > 200, `Asset dist/${asset} looks truncated`);
  }

  // Verify cached real historical May 9, 2023 Longmont 2"+ hail storm JSON
  const hailJson = JSON.parse(readDist("data/longmont-2023-05-09.json"));
  assert.ok(hailJson.frames.length >= 40, "Expected >= 40 real KFTG N0B frames");
  assert.ok(hailJson.srmFrames.length >= 22, "Expected >= 22 real KFTG N0S SRM frames");
  assert.ok(hailJson.hailTrack.length >= 30, "Expected >= 30 hail core progression track points");
  assert.ok(hailJson.warnings.length >= 4, "Expected >= 4 NWS Boulder warnings");
  assert.ok(hailJson.metars.length >= 7, "Expected >= 7 KLMO AWOS METARs");
  assert.ok(
    Array.isArray(hailJson.upperAirHourly) && hailJson.upperAirHourly.length >= 6,
    "Expected >= 6 upper-air profile hours"
  );
  const maxPwatIn = Math.max(...hailJson.upperAirHourly.map((u) => u.pwatIn));
  assert.ok(maxPwatIn >= 0.95, `Expected peak PWAT >= 0.95", got ${maxPwatIn}`);
  assert.ok(
    hailJson.lsrReports.some((r) => r.typeCode === "H" && (r.magnitude || 0) >= 2.0),
    'Expected at least one >= 2.00" hail LSR report'
  );
  const peakMaxDbz = Math.max(...hailJson.frames.map((f) => f.maxDbz));
  assert.ok(peakMaxDbz >= 68, `Expected peak dBZ >= 68 in Longmont hail frames, got ${peakMaxDbz}`);
}

async function verifyCloudflareWorker() {
  execFileSync(process.execPath, ["--check", "cloudflare/worker.js"]);

  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml"), false);

  assert.equal(resolveB2Target("/", "text/html").objectPath, "/index.html");
  assert.equal(resolveB2Target("/", "text/markdown").objectPath, "/index.md");
  assert.equal(resolveB2Target("/systems", "text/html").objectPath, "/systems/index.html");
  assert.equal(resolveB2Target("/lab/", "text/markdown").objectPath, "/lab.md");
  assert.equal(resolveB2Target("/resume.pdf", "text/html").objectPath, "/resume.pdf");
  assert.equal(resolveB2Target("/data/longmont-2023-05-09.json", "application/json").objectPath, "/data/longmont-2023-05-09.json");

  const cfOrigin = "https://f001.backblazeb2.com/file/davidfries";
  assert.equal(
    resolveB2Target("/file/davidfries/systems/index.html", "text/markdown", cfOrigin).objectPath,
    "/systems.md"
  );

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const pathname = new URL(String(url)).pathname.replace(/^\/file\/davidfries/, "");
    const rel = pathname.replace(/^\/+/, "");
    const diskPath = path.join(DIST, rel);
    if (!fs.existsSync(diskPath) || fs.statSync(diskPath).isDirectory()) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(fs.readFileSync(diskPath), {
      status: 200,
      headers: { "x-bz-file-name": rel },
    });
  };

  try {
    const env = { B2_ORIGIN: cfOrigin };

    const homeHtml = await handleRequest(
      new Request("https://davidfries.dev/", { headers: { Accept: "text/html" } }),
      env
    );
    assert.equal(homeHtml.status, 200);
    assert.equal(homeHtml.headers.get("Content-Type"), "text/html; charset=utf-8");
    assert.equal(homeHtml.headers.get("x-bz-file-name"), null);
    assert.ok((homeHtml.headers.get("Link") || "").includes("/index.md"));

    const homeMd = await handleRequest(
      new Request("https://davidfries.dev/", { headers: { Accept: "text/markdown" } }),
      env
    );
    assert.equal(homeMd.status, 200);
    assert.equal(homeMd.headers.get("Content-Type"), "text/markdown; charset=utf-8");
    assert.equal(homeMd.headers.get("Vary"), "Accept");
    assert.ok(Number(homeMd.headers.get("x-markdown-tokens")) > 40);

    const stormJsonResp = await handleRequest(
      new Request("https://davidfries.dev/data/longmont-2023-05-09.json"),
      env
    );
    assert.equal(stormJsonResp.status, 200);
    assert.equal(stormJsonResp.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(stormJsonResp.headers.get("x-bz-file-name"), null);

    const pdfResp = await handleRequest(
      new Request("https://davidfries.dev/resume.pdf"),
      env
    );
    assert.equal(pdfResp.status, 200);
    assert.equal(pdfResp.headers.get("Content-Type"), "application/pdf");

    const jpgResp = await handleRequest(
      new Request("https://davidfries.dev/images/hero.JPG"),
      env
    );
    assert.equal(jpgResp.status, 200);
    assert.equal(jpgResp.headers.get("Content-Type"), "image/jpeg");

    const missingResp = await handleRequest(
      new Request("https://davidfries.dev/does-not-exist"),
      env
    );
    assert.equal(missingResp.status, 404);
    assert.ok((await missingResp.text()).includes("Signal lost on this route"));

    const previousFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const pathname = new URL(String(url)).pathname.replace(/^\/file\/davidfries/, "");
      if (pathname === "/lab.md") {
        return new Response("Not Found", { status: 404 });
      }
      return previousFetch(url, init);
    };
    const fallbackResp = await handleRequest(
      new Request("https://davidfries.dev/lab/", { headers: { Accept: "text/markdown" } }),
      env
    );
    assert.equal(fallbackResp.status, 200);
    assert.equal(fallbackResp.headers.get("Content-Type"), "text/html; charset=utf-8");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function verifyRepoHygieneAndScripts() {
  const gitignoreLines = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split(/\r?\n/);
  assert.ok(gitignoreLines.includes(".env"), ".gitignore must ignore .env");
  assert.ok(gitignoreLines.includes(".env.*"), ".gitignore must ignore .env.*");
  assert.ok(gitignoreLines.includes("!.env.example"), ".gitignore must allow .env.example");
  assert.ok(!gitignoreLines.includes("public/"), ".gitignore must NOT ignore Vite's public/ directory");

  execFileSync("bash", ["-n", path.join(ROOT, "scripts/deploy-b2.sh")]);
  execFileSync("bash", ["-n", path.join(ROOT, "scripts/deploy-worker.sh")]);
}

async function main() {
  verifyRepoHygieneAndScripts();
  verifyHtmlRoutes();
  verifyDiscoveryAndAssets();
  await verifyCloudflareWorker();
  console.log("ALL VERIFICATION CHECKS PASSED.");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
