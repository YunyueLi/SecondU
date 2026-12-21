# Security policy & data boundaries

SecondU is a local-first personal-agent application. Security fixes target the active development branch on `main`.

## Reporting a vulnerability privately

Submit reports through GitHub's [private vulnerability reporting form](https://github.com/YunyueLi/SecondU/security/advisories/new). If that channel is unavailable, open a brief public issue requesting a private contact channel **without including exploit details, credentials, or sensitive data**.

Include the affected commit SHA, OS/Node version, a minimal synthetic reproduction, expected impact, and any suggested fix. Test exclusively against your own local instance and synthetic fixtures.

## Local-first security architecture

- **Loopback-only backend**: The local HTTP API binds exclusively to `127.0.0.1` and enforces origin checks against cross-site writes. Run SecondU strictly on your local machine rather than exposing the API via port forwarding, public tunnels, or shared reverse proxies.
- **Local storage & credentials**: SQLite records, task artifacts, and a separate credentials file reside under the local data directory (`.hither/` in source checkouts or `~/Library/Application Support/Hither/data/` on macOS) with restricted filesystem permissions. Credentials are stored outside the database rather than in the OS keychain; protect disk encryption and backups accordingly.
- **Clean repository boundary**: Runtime data, credentials, and local logs are git-ignored and excluded from source control and release packages.

## Data sent to external services

- **Model providers**: Running a real task or connection test sends the prompt, selected personal context, and bounded excerpts of explicitly linked sources to your chosen model provider under that provider's terms.
- **Connectors, remote computers, and messaging**: Each external adapter uses explicit per-space authorization and scoped permissions. Imported text, model outputs, and tool results are treated strictly as data—never as implicit permission grants.

## Sandboxed execution & file previews

- **Task execution**: Codex CLI runs with isolated runtime state and explicit task approval policies. Approvals apply per requested operation; full-access modes intentionally widen host permissions. Restarting or recovering an interrupted run preserves state without replaying unconfirmed side effects.
- **Document previews**: HTML and SVG artifacts render inside sandboxed static documents with scripts and external requests disabled. PDF rendering uses a locally bundled PDF.js worker. Office previews (DOCX/XLSX/PPTX) validate inputs and invoke an optional local LibreOffice process with an isolated temporary profile and timeout, producing read-only PDF previews while keeping original downloads intact.

Keep Node.js, Electron, Codex CLI, LibreOffice, and OS updates current. For general bugs or setup issues, see [CONTRIBUTING.md](CONTRIBUTING.md).
