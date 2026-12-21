# Quick start & self-deployment

[English overview](README.md) · [中文总览](README.zh-CN.md)

## Requirements

| Requirement | Purpose |
| --- | --- |
| Node.js 22.19+ and npm | Running from source, local builds, and test suites. Packaged macOS apps bundle Node. |
| macOS 13+ (Apple Silicon) for desktop packages; Linux/macOS for source | Desktop releases target Apple Silicon; Linux and macOS both run source builds and tests. |
| Codex CLI (optional for browsing) | Desktop packages from v0.3.0 bundle Codex CLI 0.165.0. Source runs use an installed CLI (`codex`) or `HITHER_CODEX_BIN`. |
| Your own model credentials | Needed only for real model execution, configured inside personal space. |
| LibreOffice (optional) | Local read-only PDF preview conversion for DOCX/XLSX/PPTX files. Original downloads work without it. |

## Install the macOS desktop app

1. Download the archive from the [v0.3.0 release page](https://github.com/YunyueLi/SecondU/releases/tag/v0.3.0), extract it, and open `SecondU.app`.
2. Initial macOS releases use ad-hoc signing. If macOS prompts on first launch, allow `SecondU.app` under **System Settings → Privacy & Security**. Subsequent in-app updates are signed with Sparkle Ed25519 keys.
3. Open an example space immediately to explore without credentials, or switch to personal space and add a model connection to run real tasks using the bundled CLI. See [CODEX-RUNTIME.md](docs/CODEX-RUNTIME.md).

## Run from source on `127.0.0.1`

```sh
git clone https://github.com/YunyueLi/SecondU.git
cd SecondU
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:58645> and pick the Chinese or English fictional example space to explore personal context, conversations, finance views, and versioned artifacts. See the [product walkthrough](docs/PROTOTYPE.md).

## Run a real task

1. For packaged v0.3.0 apps, use the bundled CLI directly. For source runs, verify `codex --version` or export `HITHER_CODEX_BIN` before starting the server.
2. Switch to personal space and open **Settings → Model connections**. Choose a provider, enter your API key, pick a model, and run a connection test.
3. Start a local task—for example, drafting a Markdown checklist—and watch structured execution events stream in.
4. Edit an output beside the conversation, save a new version, and compare downloads across revisions.

Connection checks send a small request to your selected provider and may incur standard API usage fees.

## Develop with live reload

Run the backend and frontend in two terminals from the repository root:

```sh
npm run server
```

```sh
npm run dev
```

Open <http://127.0.0.1:58644>. Vite proxies `/api` to `http://127.0.0.1:58645`. Restart the backend after editing `server/`; frontend edits reload automatically.

Before submitting changes, run:

```sh
npm run check:hygiene
npm test
npm run build
```

See [TESTING.md](docs/TESTING.md) for optional runtime checks involving Codex CLI and LibreOffice.

## Desktop window and local macOS bundle

```sh
npm run build
npm run desktop
```

Build a local macOS `.app` bundle:

```sh
npm run desktop:package
open out/SecondU.app
```

The desktop wrapper selects ports `58645–58649` on `127.0.0.1`, reusing an existing backend only when version, data-space identity, and runtime revision match. Quitting the app stops only the backend process it spawned.

## Self-host the static website

The official interactive demo site lives at `https://secondu.ungetsu.net/`. To build and host your own static copy:

1. Edit `website/site.json` to set your own `base` (for example `/` for a root domain or `/your-subpath/` for a subpath), `url`, `repository`, and `download` URLs.
2. Install dependencies and build `dist-site/`:

```sh
npm ci --ignore-scripts
npm ci --prefix website --ignore-scripts
node website/build.mjs
```

3. Preview locally:

```sh
python3 -m http.server 58710 --directory dist-site --bind 127.0.0.1
```

4. Deploy `dist-site/` to any static web host (GitHub Pages, Cloudflare Pages, Netlify, Nginx, etc.). Keep `robots.txt` intact and respect SecondU trademarks per Section 5 of [`LICENSE`](LICENSE) so self-hosted deployments are clearly distinguished from official SecondU services. See [website/README.md](website/README.md) for full details.

## Data paths and environment

| Path or variable | Meaning |
| --- | --- |
| `.hither/` | Default source-checkout data directory (git-ignored). |
| `~/Library/Application Support/Hither/` | macOS desktop app data root (database and files live under `data/`). |
| `HITHER_DATA_DIR` | Override the store directory explicitly. |
| `HITHER_CODEX_BIN` | Source runs only: path to the Codex executable (`HITHER_CODEX_BINARY` is a legacy alias). |
| `HITHER_USER_DATA_DIR` | Isolated desktop profile directory for development or QA. |
| `PORT` | Standalone backend port (default `58645`). |

To back up your data, stop SecondU first and copy the entire data directory (including the separate credentials file). Use a fresh `HITHER_DATA_DIR` for isolated experiments rather than modifying production records.

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| Port `58644` is in use | Reuse the active Vite session or stop your previous dev server. |
| UI loads while `/api` fails | Confirm the backend is running on `127.0.0.1:58645` and inspect `/api/health`. |
| Model execution unavailable | Verify your model connection in personal space and check `codex --version` for source runs. |
| Office preview unavailable | Install LibreOffice locally; original file downloads remain available regardless. |
| PDF preview fails | Check browser console/network logs to verify the bundled PDF.js worker loads with a JavaScript MIME type. |
| Node 22.13–22.17 test errors | Upgrade to Node 22.19+, or set `NODE_OPTIONS=--experimental-strip-types`. |

When opening an issue, include the commit SHA, OS/Node version, and a synthetic reproduction. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
