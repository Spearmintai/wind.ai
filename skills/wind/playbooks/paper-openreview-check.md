# Playbook: Academic Preprint & OpenReview Bullshit Check

Use this workflow when an ArXiv preprint or X thread claims a "breakthrough" or "solved X" (e.g. world models, JEPA, reasoning scaling).

## Step 1 — Multi-Academic Sweep (ArXiv + Semantic Scholar + OpenReview + GitHub Replications)
```bash
wind sweep "<paper title or author + method>" --deep --sources arxiv,openreview,github,hn,web
```
- Look for **independent replication repos** on GitHub (`Reappear`, `repro`, `issues`)—they consistently expose baseline/hyperparameter gaps that the viral thread omits.
- Look for **OpenReview forum links** (`openreview.net/forum?id=...`).

## Step 2 — Extract Peer Reviews & Author Track Record
```bash
wind thread https://openreview.net/forum?id=<id>
wind whois "<author handle or name>"
```
- Quote reviewer scores (`[Rating]`, `[Confidence]`, `Weaknesses`) verbatim.
- Check if code & weights actually exist vs. "will open-source soon".

## Step 3 — Contrast Claimed vs. Reproduced Metrics
- Build `palette[]` rows comparing **Headline Claim** against **Strong-Baseline / Unseen-Split / Latency Trade-offs**.
- Record missing weights or unverified splits in `open_unknowns[]`.
- Compile with `wind compile <dossier.json> --strict --open`.
