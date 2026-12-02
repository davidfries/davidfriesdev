# davidfries.dev

Personal engineering portfolio, 3D WebGL graphics lab, and distributed-systems architecture showcase for **David (DJ) Fries** (`https://davidfries.dev`).

Built as a **pre-rendered React 18 + Vite + TypeScript static SPA** with dynamically code-split **Three.js + GLSL** 3D particle shaders, deployed to a **Backblaze B2** bucket behind a **Cloudflare Worker**.

---

## Commands

```bash
npm install         # Install dependencies
npm run dev         # Generate content/profile module and start Vite dev server
npm run typecheck   # Run TypeScript strict type checking
npm run build       # Generate content, build client + SSR bundles, and pre-render dist/
npm run verify      # Validate pre-rendered routes, JSON-LD, Markdown alternates, and Worker logic
npm run preview     # Preview pre-rendered dist/ locally
```

---

## Content Structure & Editing

All personal facts, career history, 3D topologies, projects, and technology inventory live in `content/profile.yaml`. Editing `content/profile.yaml` automatically regenerates `src/generated/content.ts` during `npm run dev` and `npm run build`.

Static assets (such as `public/images/hero.JPG`, `public/images/me.jpg`, `public/favicon.svg`, and `public/resume.pdf`) are served from `public/`.

---

## Deploying to Backblaze B2 + Cloudflare Worker

1. Ensure `.env` has `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `B2_ORIGIN`, `B2_BUCKET`, and `B2_S3_ENDPOINT` (see `.env.example`).
2. Build, verify, and sync `dist/` to the `davidfries` Backblaze B2 bucket:
   ```bash
   ./scripts/deploy-b2.sh
   ```
3. Deploy the Cloudflare Worker (`cloudflare/worker.js` via `cloudflare/wrangler.toml`):
   ```bash
   ./scripts/deploy-worker.sh
   ```
