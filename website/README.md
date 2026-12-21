# SecondU interactive website

The website introduces SecondU through a live embedded product workspace, interactive feature stories, and bilingual media. Feature previews open the mounted workspace over the current reading position and restore scroll and focus when closed; `product/embed.html` also opens the workspace standalone.

Chinese/English and light/dark/system themes are supported. Visitors can explore fictional examples, import a memory summary, review candidate entries, and edit task drafts inside page memory (reloading resets edits while preserving website appearance preferences).

## Local development & build

Install root dependencies for shared product components, then install website dependencies and build:

```sh
npm ci --ignore-scripts
npm ci --prefix website --ignore-scripts
node website/build.mjs
```

`website/build.mjs` reads `website/site.json`, where the default `base` is `/` (for the official custom domain `https://secondu.ungetsu.net/`). The builder type-checks website and shared imports, bundles React and Three.js, copies curated public assets, fonts, and licenses, generates `robots.txt`, and writes the static output to `dist-site/` with a hashed build manifest.

To test an alternative subpath build without overwriting `dist-site/`:

```sh
node website/build.mjs --check-pages --base=/SecondU/
```

This writes to `.local/acceptance/website-pages-build/`. To preview `dist-site/` locally:

```sh
python3 -m http.server 58710 --directory dist-site --bind 127.0.0.1
```

## Official hosting vs. self-deployment

- **Official site**: Published automatically from `main` via `.github/workflows/pages.yml` to [https://secondu.ungetsu.net/](https://secondu.ungetsu.net/).
- **Self-hosting**:
  1. Edit `website/site.json` to update `base`, `url`, `repository`, and `download` for your own domain or repository (for example, set `"base": "/my-fork/"` if hosting under a repository subpath).
  2. Run `node website/build.mjs` (or pass `--base=/your-subpath/`).
  3. Serve `dist-site/` from any static host (GitHub Pages, Cloudflare Pages, Netlify, Nginx, etc.).
  4. Respect Section 5 of [`../LICENSE`](../LICENSE): self-hosted deployments and forks must clearly distinguish themselves from official SecondU releases and hosted services and must not misuse SecondU trademarks.

## Crawler & license gates

`website/build.mjs` emits `dist-site/robots.txt` blocking Anthropic and Claude crawlers (`ClaudeBot`, `Claude-Web`, `Claude-User`, `Claude-SearchBot`, `anthropic-ai`, `Anthropic-AI`), matching `public/robots.txt` and Section 3 of [`../LICENSE`](../LICENSE). Both files and the build script are verified automatically by `npm run check:hygiene`.

Regenerate bundled third-party license notices when dependencies change:

```sh
node scripts/license-notices.mjs
node scripts/license-notices.mjs --website
```

## Architecture & key modules

- `src/EmbeddedProduct.tsx` & `src/embed/main.tsx`: Mount the canonical desktop `App` inside a sandboxed iframe (`allow-forms` enabled, network and top-navigation blocked via CSP) while preserving drafts across language and theme switches.
- `export-examples.mjs`: Exports the Chinese (`万叶`) and English (`Caspian`) fictional spaces from the desktop initialization chain into an isolated in-memory API with curated assets in `embed-public-assets.json`.
- `src/FinanceStory.tsx` & `src/FinancePreview.tsx`: Present the six-view bilingual finance showcase (**Overview, Portfolio, Structure, Allocation, Details, Holdings**) backed by `finance-example.mjs` ([Finance guide](../docs/FINANCE.md)).
- `src/Capabilities.tsx`, `src/DecisionSupport.tsx`, `src/ExpertShowcase.tsx`: Connect feature narratives, the career-discussion outline, and the desktop specialist badge catalogue directly to live workspace routes.
- `src/Development.tsx`: Renders the shared build timeline directly from `docs/review.json`.
- `src/UnderstandingSystem.tsx` & `src/Benchmark.tsx`: Embed the interactive understanding/execution architecture diagrams and the inspectable `benchmark/` results viewer.
- `src/ProductPreview.tsx` & `src/visual-refresh.css`: Scope homepage styling under `.site-home`, serve bilingual light/dark captures from `docs/readme-assets/`, pause off-screen animations, and respect `prefers-reduced-motion`.
