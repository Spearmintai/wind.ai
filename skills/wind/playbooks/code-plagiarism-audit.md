# Playbook: Forensic Open-Source Code Palette & Clone Audit

Use this workflow when auditing whether a viral repo is genuinely built from scratch or a renamed fork / wrapper / license-stripped derivative.

## Step 1 — Deep Structural AST Palette
```bash
wind palette <claimed-owner/repo> <upstream-owner/repo> --deep
```
Inspect both layers of evidence:
1. **`overlap`**: `recursive_path_jaccard` (400-path recursive tree), `dependency_jaccard`, `license_mismatch`, and `created_gap_days` (who shipped first).
2. **`code_audit` (`src/ast-diff.mjs`)**: compares normalized control-flow k-gram fingerprints (`structural_similarity`) vs raw lexical similarity (`raw_token_similarity`).
   - **Smoking gun**: `renamed_clone_signal: true` (`structural_similarity >= 0.65` while `raw_token_similarity` is much lower → variables were renamed while preserving logic!).

## Step 2 — Audit Commit History & Maintainer Provenance
```bash
wind whois <claimed-owner/repo>
wind diff <claimed-owner/repo>    # snapshot current README & latest commit SHA to catch force-pushes!
wind sweep "<repo name> fork OR license OR copied" --deep
```

## Step 3 — Fair-Reporting & Strict Compilation
- State exact measured percentages, file paths, and commit dates.
- Never claim "fraud" or "illegal" unless verified by primary license diff or official legal/maintainer admission—use precise tags (`FORK / WRAPPER`, `LICENSE CONTROVERSY`, `RENAMED CLONE SIGNAL`).
- Compile via `wind compile <dossier.json> --strict --open`.
