# Changelog

User-visible changes are recorded here. Product decisions and implementation history are available in [Development](docs/DEVELOPMENT.md) and [Iteration](docs/ITERATION.md).

## 0.5.2 — 2026-12-24

- Add native **macOS 26 (Tahoe) `NSGlassEffectView` Liquid Glass** support (`desktop/native/native_glass.mm`, `desktop/build-native-glass.mjs`, `desktop/native-glass.cjs`, `src/design-system/native-glass.css`) for both the main Electron desktop window (`18px` floating rounded sidebar island, transparent compositor backing with zero ghosting, split-pane floating islands) and the `22px` menu bar tray popover, with live Light/Dark and Classic hot-switching, cross-SDK dynamic resolution (compiles cleanly on macOS 15 & 26 SDKs), embedded packaging/signing, and seamless macOS 15 fallback.
- Fix the Chromium + Radix UI `will-change: transform` Backdrop Root bug in `src/design-system/continuity.css` so all menus, popovers, and dropdowns render real `blur(44px)` frosted glass without unblurred background text bleed-through.
- Unify all seven unconnected Personal Space Digital Twin views onto the modern `Vault` shell (`VaultConnectPlaceholder.tsx`) with inline vault mounting so fresh installs match the real connected product architecture, and auto-hide the sidebar onboarding card once a local memory vault is connected.

[Release notes / 完整版本说明](docs/releases/v0.5.2.md).

## 0.5.1 — 2026-12-24

- Upgrade Visual Memory (`#photos`) Places with an offline Three.js WebGL2 **3D Globe ↔ 2D 4K Monochrome Topographic Relief Atlas** (`VaultPhotoPlaces.tsx`, `src/cognition/vault/atlas/`) featuring 78k land stipple particles, dynamic Apple Photos–style photo-thumbnail cluster pins, region jump presets, and localized destination cover cards synced live to `country`/`state`/`city` photo filtering.
- Redesign the Photos topbar around Apple Photos conventions: centered `Years / Months / All` segmented control, click-to-expand frosted semantic search overlay, native aspect-ratio toggle icon, favorites toggle, and 3-step `− / +` grid zoom stepper with zero horizontal layout shift across laptop viewports.
- Rebuild the right-edge photo timeline scrubber with precision horizontal year/month ruler marks, live viewport scroll-sync, optical cursor laser hairline, floating Monochrome Liquid Glass date callout, keyboard stepping, and zero vertical shift on jump.
- Add zero-dependency CLDR Chinese pinyin-initial search (`zhSearch.ts`) across People, Voice Timeline, and Conversations; optimize Relationship Graph pan/zoom to 60fps via direct `viewportRef` canvas updates; add independent 2D/3D graph toggling, live birthday-based age computation in person dossiers, and zero-flash Twin Vault startup caching.
- Replace remaining native `<select>` controls with monochrome translucent popovers, refine Hub arc gallery card masking and Local Vault Settings modal 8pt spacing, align topbar and content margins on a shared `24px` vertical grid, unify sticky vault headers on canonical `--hither-glass-pop` tokens, and fix Classic mode's `1px` workspace outer border continuity.

[Release notes / 完整版本说明](docs/releases/v0.5.1.md).

## 0.5.0 — 2026-12-22

- Introduce the pluggable local memory vault protocol (`shared/contracts/twin-vault.ts`, `server/twin-vault/service.mjs`) and retire legacy memory import / demo activity / MCP fragments while keeping the public repo and demo spaces strictly fictional.
- Unify all eight Digital Twin workspaces around a locked `56px` frosted titlebar with container-query multilingual and multi-viewport responsiveness (`@container` + `minmax(max-content, 1fr)` + `scrollbar-gutter: stable`) for zero-jump tab switching and zero overlap across Chinese and English layouts.
- Upgrade Visual Memory (`#photos`) with luminous frosted-glass real-photo Year/Month covers (adapting natively to Light and Dark themes), proportional timeline scrubber, square/natural-aspect masonry toggle, and an HTTP `206` range video lightbox with Finder reveal.
- Refine Twin Building (3D particle portrait + 9 Risograph fine-art arc cards), Editorial Chronicle Timeline, Direct/Groups/Moments Conversations with inline media and deep links from Relationships, Voice Timeline transcript/audio playback, Obsidian-style Relationship Graph controls, and Dark Mode glass surfaces.
- Add a native macOS menu bar Liquid Glass popover synced with the app's Light/Dark theme (equal-width dock controls, 0% idle CPU when hidden), default-on digital twin context without a redundant home toggle, collapsible reply memory citations, and automatic gzip compression (`>= 8 KB`) with backend cache prewarming.

[Release notes / 完整版本说明](docs/releases/v0.5.0.md).

## 0.4.0 — 2026-12-22

- Add the Voice Timeline workspace under Digital Twin with read-only local Auday database integration, audio streaming (`Range` 206) and `.caf` transcode caching, manual audio/transcript import (text, SRT, VTT, JSON), external annotation linking and JSON import, synced lyric-style transcript follow, and inline participant/speaker/tag/note annotation.
- Introduce the unified Monochrome Optical Liquid Glass design system with a switchable Classic surface mode in Settings → Appearance, preserving Moonlit Light/Dark themes, Atmosphere presets, and Breathing Glow. Fix popover backdrop-filter blur across Chromium/Electron, dark-mode contrast, form control alignment, toolbar dividers, and segmented track symmetry.
- Upgrade continuity motion across the app: GPU-composited sliding pill indicators on Timeline, Library, Projects, Voice Timeline, Workbench, and Memory Import; zero-dependency native FLIP layout reflow for Library grid/list switching; desktop semantic sidebar icon hover micro-animations; crisp 160ms menu unfold with 25ms item stagger; tactile press feedback; scoped split-pane entrances; and full Reduce Motion fallback.
- Streamline navigation and UI copy: add a default-off Developer view toggle in Settings → General, simplify Digital Twin navigation, and standardize headings, empty states, form labels, and action verbs across workspaces.
- Deliver full-stack performance improvements (lazy-loaded workspaces, trimmed first-load bundle, SQLite WAL tuning and indexes, revision-cached `/api/bootstrap` with `ETag`/`304`/`gzip`, range streaming) and repository hardening under the MIT + No-Anthropic license.
- Rotate the Sparkle Ed25519 signing key for v0.4.0 onward (users on v0.3.0 or earlier should install v0.4.0 manually from GitHub Releases).

[Release notes / 完整版本说明](docs/releases/v0.4.0.md).

## 0.3.0 — 2026-11-05

- Bundle pinned Codex CLI 0.165.0 with the desktop app. The execution component updates with SecondU; configure a model connection to run tasks without a separate CLI installation.
- Add reviewable workflow plans, per-member model choices, dependency scheduling, file handoffs, saved workflow reuse and continuation of interrupted runs. Reruns begin with the new goal and materials and require confirmation before dispatch.
- Refine expert conversations, collaboration records, member sessions and result navigation. Keep real task states, replies and file provenance inspectable.
- Show the complete fictional finance portfolio on first entry to the desktop example, using the same dated scenario as the website and preserving existing local ledgers.
- Improve finance context attachments, currency selection, and narrow-screen pages and controls. Correct short-message bubble width and macOS dialog clearance.
- Include capability packages and the local Office document toolchain, preserving third-party notices and the task-oriented expert entry points.
- Integrate the published website refresh and update setup documentation.
- Remove redundant prompts from the home composer and tighten suggestion spacing.
- Discard obsolete temporary app copies after a successful build switch; restore the previous output if the switch fails.

[Release notes / 完整版本说明](docs/releases/v0.3.0.md).

## 0.2.1 — 2026-10-25

### Added

- Add a native finance workspace with overview, accounts, holdings, market data, liabilities, income and spending, and planning. Inspect asset structure, allocation and account details, customize 13 overview components, and keep original currencies, dates and valuation sources visible.
- Record transactions manually or import local CSV files with column mapping and a confirmation preview. Manage bills, subscriptions, recurring income, budgets, goals, credit records, scenario calculations and local weekly reports; prepare scoped finance snapshots as unsent conversation attachments.
- Add account integrations for Moomoo, Plaid, Teller, TrueLayer, Interactive Brokers Flex and SnapTrade, with preview, account selection, mapping and synchronization.
- Add financial research connections for Alpha Vantage, Morningstar, FactSet, Daloopa, Fiscal.ai, Quartr Pro, Crunchbase, Financial Modeling Prep and LSEG.
- Expand bilingual onboarding to ten chapters with Personal Finance and Set Up Your Workspace, including direct entries into finance and computer settings.
- Add a complete bilingual Finance example with six interactive website views: overview, portfolio, structure, allocation, details and holdings.

### Changed

- Organize Finance, Agents and the library as optional, pinnable modules, with expandable finance and Agent navigation and saved preferences per space. Rework the connector directory into compact service rows and separate account information from setup.
- Bring local runtime checks and SSH computers together in computer settings. Keep checks, remote preparation, execution state and recoverable removal distinct; detect missing or outdated remote components and prevent older requests from overwriting a newer check.
- Use compact home suggestions with separate prompt and source previews, dismiss/restore controls and conversation-specific text drafts. Keep attachment actions in one composer entry and improve narrow-screen tools, project links and navigation.
- Share one persisted accent across the interface and activity glow: six solid colors, Spectrum and a custom color. Spectrum with Subtle activity is the default; the composer uses a soft breathing glow only while work is running and respects reduced motion, pause and completion.
- Open website feature previews over the current reading position, preserve the mounted workspace and unsent drafts, and restore scroll and focus on close. Center the website navigation and simplify its footer, public contact links, theme and language choices.
- Update the model configuration shown in public examples to Kimi K3.1 Pro. Refresh bilingual product media and add Finance overview and portfolio images.
- Maintain the desktop and web dependencies: Electron 44.9.3, MCP client/server 2.3.1, Vite 8.3.5 and Zod 4.6.7, with scoped KaTeX and transitive dependency patches.

### Fixed

- Keep asset-panorama dialogs at a consistent size across views, scroll content beneath stable controls, and align structure, allocation and details with the available width. Improve searchable institution selection and account/liability filters.
- Let short user message bubbles fit their own content when a quoted message is longer. Remove repeated personal-context controls below replies, simplify error and project actions, and preserve dismissed introduction cards.
- Correct stretched segmented controls, small institution labels, duplicate form labels, low-contrast navigation, blurry financial-service icons and responsive layouts across settings, finance and Agent pages.
- Use a declared market time zone for quote timestamps, falling back to the browser's local zone. Keep date-only NAV observations on their original calendar date and show the actual time zone and offset in timestamp details.

See the [release notes](docs/releases/v0.2.1.md), [v0.2.1 version page](https://github.com/YunyueLi/SecondU/releases/tag/v0.2.1) and [finance guide](docs/FINANCE.md).

## 0.2.0 — 2026-10-20

### Added

- Build a personal digital twin from seven material entries: existing sources, text and notes, photos and video, conversations, imported memory, connections, and direct writing. A shared 3D portrait reflects saved materials and confirmed understanding.
- Preserve original files before processing. Inspect source records, review extracted candidates against their evidence, correct or skip suggestions, and carry confirmed context into a new task draft.
- Choose whether direct input is used only for the current task or contributes to personal understanding. Local source changes can trigger an explicitly enabled, read-only assessment and an optional suggestion in the associated conversation.
- Open the dedicated mobile interface from the desktop. Mobile navigation, source reading, imports, conversation tools and settings reuse the same local service and data model.
- Explore twin building in a new bilingual homepage feature section and through the current interactive product example.

### Changed

- Restore the selected Cover Flow material treatment; use dot-and-line navigation and show existing-material or connected status only when the underlying state supports it.
- Unify model, attachment and permission controls across desktop and mobile; use the shared Notion icon and a generic “View full profile” action.
- Update the bilingual README and shared product development record to describe current features and their limits.


[Download and release notes](https://github.com/YunyueLi/SecondU/releases/tag/v0.2.0).

## 0.1.5 — 2026-10-10

### Added

- Add in-app macOS updates through a sidebar download icon, an update group within General settings and the application menu. Official Sparkle 2.9.6 handles the native update window, download, verification and installation; there is no standalone update page.
- Discover releases in the background without automatic downloads or restarts, and show progress from actual download bytes. Update archives are verified with the app's embedded Ed25519 public key.
- Protect ordinary quits and update restarts with checks for drafts, pending edits and active work. The backend drains accepted requests and checks all spaces before closing; timeouts do not forcibly cancel work.
- Preserve the original window and drafts when the macOS close button hides it. Repair startup retry handling and disable feedback inputs while saving.


[Download and release notes](https://github.com/YunyueLi/SecondU/releases/tag/v0.1.5).

## 0.1.4 — 2026-10-08

### Changed

- Show current task activity and recorded elapsed time in a compact summary, with expandable tools, plans and collaborators linked to the existing workbench. Repeated start notifications preserve confirmed results, and represented collaboration updates no longer repeat in the event feed.
- Distinguish approval waits, requests for information, operation review and terminal outcomes. Unconfirmed remote dispatch or connection state is explicit; a lost connection does not imply a stopped task or justify an unverified live timer.
- Improve mobile Hero spacing, text-link visibility, route details and keyboard focus around the product example. Share Hero pause controls, clear transient character trails when paused, and improve theme initialization and static bilingual share metadata.
- Load website development records only when opened and omit redundant frozen task responses from startup data, preserving computed task context, traces and feedback.
- Reduce website artwork transfer with transparent WebP variants, share repeated example data, prioritize the Hero image and defer offscreen video/report UI. Keep slow examples loading after 20 seconds instead of reporting a false failure.
- Widen Hero glyph clearance to an 8px clear edge with a 7px fade, and replace the rejected book artwork with an ivory frame and lavender glass door.
- Exclude only `.DS_Store` Finder metadata during desktop package copying, preserving all other copy rules and framework symlinks.


[Download and release notes](https://github.com/YunyueLi/SecondU/releases/tag/v0.1.4).

## 0.1.3 — 2026-10-02

### Fixed

- Align the native macOS navigation control with the window controls and keep its clickable region separate from draggable window surfaces when navigation collapses.
- Load the website's product example reliably under the published subpath, confirm its ready state and provide an explicit retry after loading failures.
- Keep the homepage's upright, ordered 2ndU characters clear of actual portrait and text shapes in both themes.

### Added

- A 24-scenario personal-context benchmark with six dimensions, three conditions and two repetitions: all 144 attempts, including 143 replies and one timeout, are retained for inspection. The SecondU condition met 43 of 48 decision checks; raw retrieval met 48 of 48. The website shows a compact summary and links to the full report.
- A dedicated privacy illustration and concise bilingual benchmark and artwork notes in the README.


[Download and release notes](https://github.com/YunyueLi/SecondU/releases/tag/v0.1.3).

## 0.1.2 — 2026-10-01

### Added

- Reviewable memory import, individual correction and confirmation, unsent context-bearing task drafts, and portable JSON/Markdown exports.
- Explicitly scoped, revocable read-only MCP context access and a unified setup catalogue for 13 messaging platforms.
- Authored bilingual career discussions with editable comparison outlines, plus the initial 12-call synthetic context comparison.

### Changed

- Rebuild the bilingual website around the actual workspace, page-local imports and editing, and demonstrations that pause on interaction. Improve native navigation collapse, fullscreen and mobile controls.
- See the [release notes](docs/releases/v0.1.2.md) for installation details.

## 0.1.1 — 2026-10-01

See the [release notes](docs/releases/v0.1.1.md).

### Fixed

- Index untouched American example conversations as explicit demo histories so editing a message can preserve the original and create a correctly truncated branch. Existing replies, saved results, user changes and deleted records remain intact.

### Changed

- Restructure the website around the complete desktop example workspace, with capability links and real expert badges. Example actions remain isolated in the browser without model requests or access to personal records.
- Keep desktop bundle and application versions aligned with the root package version.

## [0.1.0](https://github.com/YunyueLi/SecondU/releases/tag/v0.1.0) — 2026-10-01


### Added

- Original-preserving message revision branches, quoted replies and message reactions.
- Lead-based teams with on-demand specialist execution records, separate from saved member identities.
- Format-specific artifact cards and previews: highlighted code, Markdown, CSV/TSV, static HTML/SVG, images and a local PDF reader. Modern Office files can use optional LibreOffice conversion while retaining their originals.
- Updated onboarding scenes using product components for message iteration, team setup, dispatched work and file formats; fictional demonstrations remain labelled.
- Public project documentation, contribution and security guidance, issue/PR templates and source-build/local-test CI configuration.
- A bilingual website with local interactive examples, a portrait particle scene, theme controls and explicit development previews. Website deployment is recorded separately.

### Changed

- Model providers are directly selectable in a compact grid; permission controls and collaboration settings use a compact layout.
- Shared work panels resize by pointer or keyboard and expand within the main workspace while keeping navigation available.
- Four original decorative themes, clearer personal-profile headings and compact context controls follow the shared visual language.
- Example-space entry and exit are direct actions. Example data remains separate from personal records.
- Development review uses an updateable visual timeline with underlying evidence links.
- Product branding is SecondU; compatible Hither data paths, environment variables and internal identities remain.

### Fixed

- Updated the desktop runtime to Electron 44.5.1 and its maintained ZIP extractor; narrowly override the SDK Lodash dependency to patched 4.18.1. The desktop now requires macOS 13 or newer.

- Market badges scale as a complete card; flipping a badge hands keyboard focus to the visible side.
- Production CSS cascade initialization preserves official SDK component styling after bundling.
- PDF worker and WASM responses have the correct MIME types under `nosniff`.
- Native startup matches the data space and a content-based runtime revision before reusing a backend, leaving incompatible listeners alone.
- Historical artifact selection now keeps the title, preview and exact-byte download on the same saved version. Unsaved drafts do not silently become downloads.

### Compatibility

The macOS build requires Apple silicon and macOS 13 or newer. It is not Apple-notarized. Real tasks require a configured model connection; scheduled work depends on the local service remaining online.

## Prototype history

- **2026-09-30:** Hither was renamed SecondU. The local desktop, bilingual fictional spaces and personal-context product direction were refined. Retained branding snapshots are historical evidence, not current product source.
- **2026-09-29:** Initial local personal-agent workbench, traceable cognition, controlled tasks, persistence and official SDK UI component work entered repository history.
