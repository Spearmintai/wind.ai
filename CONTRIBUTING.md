# Contributing to Wind.ai

Thank you for helping give AI agents live internet speed.

## Core Design Tenets
1. **Zero external runtime dependencies**: Pure Node.js 20+ ESM (`dependencies: {}` in `package.json`). No native modules, no heavy build step.
2. **Receipts over prose**: Every claim in a dossier must link to a primary artifact (URL, commit SHA, paper ID, or verbatim quote). Never weaken `validateDossier({ strict: true })`.
3. **Graceful degradation**: Keyed providers (`x`, `xhs`, `tavily`, `we2api`) must degrade cleanly with an `unconfigured` status and hint when keys are absent — never crash a sweep.
4. **Cross-platform**: All code must pass on Windows, macOS, and Linux.

## Local Development

```bash
git clone https://github.com/Spearmintai/wind.ai.git
cd wind.ai
npm test
node ./bin/wind.mjs doctor
```

## Adding a Provider
1. Create `src/providers/<name>.mjs` exporting `name`, `label`, `requiresAuth`, `search(query, opts)`, and optionally `isConfigured()`.
2. Register it in `src/sweep.mjs` (`PROVIDERS` and `DEFAULT_SOURCES`).
3. Add offline parser/unit tests in `test/wind.test.mjs` (CI tests must pass offline without live network assumptions).

## Submitting a Showcase Dossier
- Only submit **public, verifiable technical, open-source, or research cases** backed by primary receipts (GitHub commits/issues, arXiv papers, public threads).
- Do not submit private personal disputes, doxxing, or sensitive personal/medical cases.
- Verify your JSON passes `node ./bin/wind.mjs compile examples/<slug>.json --strict`.
