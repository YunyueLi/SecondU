# Testing and acceptance

Tests, build output, real provider calls and rendered acceptance are separate evidence. Record the commit/build and the path actually exercised; a previous pass does not certify a changed package.

## Default checks

```sh
npm ci
npm test
npm run build
```

The source test command is `node --test tests/*.test.mjs`. Use Node 22.18+ so direct TypeScript fixture imports can be stripped by Node; on 22.13–22.17, explicitly enable `NODE_OPTIONS=--experimental-strip-types`. The build performs TypeScript checking before Vite bundling.

Default tests use temporary local data, synthetic documents and local protocol servers. They cover state and persistence, approvals, imports, workspace isolation, model adapters, task/team behavior, artifact versions and original bytes, guide fixtures, native startup identity and selected frontend logic. They do not need real model keys, accounts, an SSH host or Codex CLI. Tests marked for an installed runtime or converter are skipped unless opted in.

The CI workflow runs build and default tests on Node 22, on Ubuntu and macOS, with read-only repository permissions and no application secrets. Electron binary download is skipped because CI does not launch the native GUI. This checks source compatibility on those runners; it does not notarize, publish or visually accept a desktop bundle. Hosted results are shown in [GitHub Actions](https://github.com/YunyueLi/SecondU/actions/workflows/ci.yml) after a run exists.

## Targeted examples

```sh
node --test tests/artifact-content.test.mjs tests/artifact-format.test.mjs tests/artifact-pdf.test.mjs tests/office-artifacts.test.mjs
node --test tests/message-revisions.test.mjs tests/room-reactions.test.mjs tests/task-reactions.test.mjs tests/team-runs.test.mjs
node --test tests/guide-progress.test.mjs tests/guide-timing.test.mjs tests/guide-examples.test.mjs
node --test tests/startup.test.mjs tests/runtime-revision.test.mjs
```

Choose tests for the changed contract. Do not add a test that only repeats an implementation detail, or repeatedly run an unchanged suite instead of investigating a failure.

## v0.2.1 finance and interface checks

Targeted suites cover account/source arithmetic, manual valuations, CSV mapping and duplicate detection, recurring plans, journal analysis, weekly reports, provider consent/preview/mapping and transaction reconciliation. Use fictional accounts and isolated stores; passing provider fixtures does not establish production access to every institution or region.

```sh
node --test tests/finance-runtime.test.mjs tests/finance-provider-runtime.test.mjs tests/finance-provider-journal.test.mjs
node --test tests/finance-csv-import.test.mjs tests/finance-assets.test.mjs tests/finance-weekly-report.test.mjs tests/finance-weekly-automation.test.mjs
node --test tests/appearance-sync.test.mjs tests/local-appearance.test.mjs tests/activity-edge.test.mjs
node --test tests/navigation-preferences.test.mjs tests/computer-probe.test.mjs tests/remote-computers.test.mjs tests/remote-integration.test.mjs
```

Rendered review should cover all three panorama content layouts and fullscreen boundaries, institution selection, account/liability filters, source timestamps, hidden amounts, home prompt/source previews, narrow composer tools, settings persistence, long-quote/short-message bubbles and new onboarding chapters. Activity checks require a controlled running task, completion through normal polling, reduced motion, disabled effects and both themes. Final package, update-feed and website delivery checks remain separate from these browser paths. Current scoped results are in [Development](DEVELOPMENT.md#2026-10-25-v021-发布准备); historical totals below retain their original scope.

## Opt-in local integration

With Codex CLI installed and discoverable:

```sh
HITHER_TEST_REAL_CODEX=1 npm test
```

These extra checks use the installed Codex process, isolated runtime homes, OS permission checks and local model-protocol fixtures. They are distinct from real cloud-provider evaluation and should not use personal account credentials.

With LibreOffice installed:

```sh
HITHER_TEST_REAL_OFFICE=1 node --test tests/office-artifacts.test.mjs
```

This converts synthetic DOCX, XLSX and PPTX fixtures with the actual local converter and checks valid PDF bytes (layout fidelity for complex Office documents varies with the local LibreOffice renderer). Converter failure and timeout tests are already in the default suite using local fixtures.

## Browser and native review

For interface changes, build and open the actual affected screen. Check the action, resulting state, keyboard path and relevant narrow layout, using fictional data. Do not substitute a screenshot of a previous build.

For artifacts, verify the specific type: source collection → preview → edit where supported → save → reopen → select a historical version → download the selected version. Confirm bytes as well as labels. Office preview is a conversion, while download returns the original Office bytes. A missing-original fixture must stay unavailable.

For runtime work, verify task creation, relevant context and constraints, actual completion/interruption, file contents and persisted state after reopening. A small real provider run proves only that specific path; it does not establish model quality or all-provider compatibility.

For a native delivery, rebuild/package, reopen it and verify the runtime fingerprint, the correct local space and the changed screen. Browser success alone is not native-package acceptance. Keep ad-hoc signing separate from Apple notarization.

Public evidence must contain only fictional data. Private logs, raw personal records and local research archives do not belong in a PR, CI artifact or screenshot gallery.

## Dependency updates

Run `npm audit` when changing dependencies. Electron is pinned to a current stable release, and the installed Apps SDK UI 0.2.2 dependency on Lodash 4.17.21 is narrowly overridden to 4.18.1. The override addresses [CVE-2026-4800](https://github.com/advisories/GHSA-r5fr-rjxr-66jc) and related prototype-pollution fixes without replacing the UI library. Electron 44.9.3 retains the maintained `@electron-internal/extract-zip` and includes the [certificate mitigation](https://github.com/advisories/GHSA-jr5w-w6x2-84p9); the [platform change](https://www.electronjs.org/docs/latest/breaking-changes#removed-macos-12-support) establishes the macOS 13 minimum. The release also pins MCP client/server 2.3.1, Zod 4.6.7 and Vite 8.3.5, updates transitive request/parser dependencies, and narrowly overrides the UI library’s KaTeX to 0.18.2 for its [trust-restriction fix](https://github.com/advisories/GHSA-238p-pmpm-9mq7). Regenerate license notices and repeat clean install, full tests, source build and native acceptance after updates. An audit with no findings is a dated dependency check, not a security certification.


## Recorded release verification baselines

- **v0.2.1 (`9532abbbb43d4dd5d869cfe0ddcd15dd5356a267`, 2026-10-25)**: passed macOS and Ubuntu CI, 1,166 local tests (13 opt-in skips), and all 23 website finance tests. The packaged Electron 44.9.3 / Node 24.22.0 / SQLite 3.53.4 runtime verified service identity, 30 frontend assets, 24 poster hashes, native finance persistence across quit/reopen, sealed archive + appcast Ed25519 verification, and desktop/390px rendered checks on the deployed website and GitHub READMEs.
- **v0.1.0 release baseline (2026-10-01)**: clean source build and 555 passing default tests (10 opt-in skips), plus packaged macOS arm64 runtime identity, WASM MIME, Office preview/versioning, native titlebar/fullscreen, shutdown lifecycle, and US example project browsing checks. Full historical details are preserved in [Development](DEVELOPMENT.md#2026-10-01-发布前文档与应用包核对) and [Iteration](ITERATION.md#2026-10-01-全部连续反馈交付核对).
