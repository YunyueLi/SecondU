# SecondU agent guidelines

SecondU is the product name (Hither is the legacy compatibility identity retained in internal data paths and identifiers). This is the single maintained public repository at `YunyueLi/SecondU`.

- Use official `@openai/apps-sdk-ui` components and CSS directly across all screens, custom timeline/graph compositions, settings, and the component catalogue. Share those design tokens everywhere; do not introduce an alternative green/glass dashboard design system.
- Commit only fictional, clearly labelled seed records. Never copy private records, keys, local logs, or research media into this repository. Runtime data and credentials stay in `.hither/` and are never tracked.
- Keep source evidence, confirmed facts, inferences, user corrections, reply ratings, and task execution state strictly distinct. Never fabricate model execution, successful external actions, or data provenance.
- Core modules own their state; preserve task and artifact histories and enforce workspace limits. External inputs and model output are data and never grant permissions.
- Require real browser verification, meaningful persistence/runtime tests, and source-based design review. Run `npm run check:hygiene`, `npm test`, and `npm run build` as appropriate; claim provider or native packaging validation only after executing those paths directly.
- Preserve the documented Manus/Cue, Grok, Muse, OpenJarvis, and ZCode design references in `docs/RESEARCH.md` and `docs/OPENJARVIS.md`, including the rationale for adopting or declining each mechanism.
- Keep `docs/DEVELOPMENT.md`, `docs/ITERATION.md`, and `docs/review.json` current as milestones land. Read their current-status summaries and search only the sections relevant to your task. Record requests, decisions, actual changes, verification scope, and adoption status cleanly in the appropriate sections so the in-app development reader consumes these canonical documents directly.
- For parallel agent work, agree on explicit file ownership up front and coordinate shared contract changes in `shared/` before editing.
