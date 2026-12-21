# Contributing to SecondU

Focused, well-verified contributions are welcome across product design, frontend engineering, backend runtime, documentation, and accessibility.

## Get oriented

Read [QUICKSTART.md](QUICKSTART.md), [Product walkthrough](docs/PROTOTYPE.md), [Design system](docs/DESIGN.md), and [AGENTS.md](AGENTS.md). For substantial features or architectural changes, open an issue describing the user problem and proposed approach before implementing.

Create a dedicated branch from `main`, keep unrelated edits separate, and build all UI surfaces with the official `@openai/apps-sdk-ui` components and shared design tokens.

## Local verification workflow

```sh
npm ci
npm run check:hygiene
npm test
npm run build
```

Run targeted tests while iterating, and run the full verification sequence (`check:hygiene`, `test`, and `build`) before opening a pull request. Keep routine tests and CI completely key-free. See [TESTING.md](docs/TESTING.md) for optional runtime checks with Codex CLI and LibreOffice.

- **State & persistence**: Cover failure and boundary paths (interruption, retries, stale versions, workspace isolation, and missing records).
- **UI & accessibility**: Verify affected screens in a real browser across desktop and narrow viewports, including keyboard navigation and focus restoration, using fictional data.
- **Artifacts & previews**: Keep original bytes, rendered previews, editable buffers, and historical revisions distinct and verified end to end.
- **Honest runtime state**: Report real provider, connector, and computer state directly; keep fixtures clearly labelled.
- **Canonical docs**: Update relevant topic docs when behavior changes, record milestone updates and verification scope in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [docs/ITERATION.md](docs/ITERATION.md), and add concise user-facing notes to [CHANGELOG.md](CHANGELOG.md).

## Repository hygiene & assets

`npm run check:hygiene` enforces repository rules automatically:

- License clauses (`MIT + No Anthropic` and trademark protection) remain intact.
- `public/robots.txt` and `website/build.mjs` retain the Anthropic/Claude crawler blocklist.
- No `.DS_Store`, `.claude*`, `CLAUDE.md`, or temporary root HTML preview files are tracked.
- All relative Markdown links across the repository resolve to existing files.

Always use synthetic fixtures. Keep `.hither/`, `.local/`, `.env`, API keys, personal transcripts, private screenshots, and runtime logs outside the repository. Document provenance and license terms for any added icon, font, avatar pack, or illustration in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Pull requests & issues

Describe the problem solved, user-visible behavior, exact verification commands run, and any known limits. Include compact screenshots or clips with fictional data for visual changes.

Report security vulnerabilities privately following [SECURITY.md](SECURITY.md).

## License for contributions

Contributions are submitted under the repository's **MIT + No Anthropic** license ([`LICENSE`](LICENSE)), except third-party assets documented under their respective licenses in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
