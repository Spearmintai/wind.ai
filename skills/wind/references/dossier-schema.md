# `wind.dossier.v1` JSON Schema

Pass a JSON file matching this structure to `wind compile <file.json>` (or pipe via `wind compile -`) to generate both `.wind.md` (AI Context Pack) and `.dossier.html` (Human Hammer Pack).

```json
{
  "schema": "wind.dossier.v1",
  "slug": "short-kebab-slug",
  "title": "Sharp Editorial Headline (Contrast Claim vs. Reality)",
  "subtitle": "1-sentence factual scope: sources swept + timeframe",
  "category": "ACADEMIC CHECK | CODE PALETTE | VC / STARTUP | LIVE DRAMA",
  "verdict_badge": "SHORT PUNCHY BADGE (e.g. 90% HYPE WRAPPER / VERIFIED CRACKED / MIXED RECEIPTS)",
  "verdict_tone": "fraud | hype | caution | legit",
  "confidence": "HIGH | MEDIUM | EARLY",
  "tldr_dream": "2-3 sentences summarizing the subject's best-case PR / claim.",
  "tldr_reality": "2-3 sentences summarizing what primary receipts, comments, and code/papers actually prove.",
  "roast_verdict": "1-3 punchy, evidence-locked sentences. Cold irony > insults. Zero RLHF hedging.",
  "stats": [
    { "label": "METRIC NAME", "value": "3.2M views", "delta": "vs. 0 reproducible benchmarks" }
  ],
  "palette": [
    {
      "aspect": "Core Claim / Module / Equation",
      "tag": "OVERCLAIM | WRAPPER | PRIOR ART | VERIFIED",
      "dream": "Exact claim made by the subject.",
      "dream_ref": "Source label or timestamp",
      "reality": "Exact counter-receipt, prior paper, commit, or comment pushback.",
      "reality_ref": "URL / SHA / paper citation"
    }
  ],
  "timeline": [
    {
      "time": "2026-12-16 14:20",
      "actor": "Subject / Critic / Reviewer",
      "source": "X | HN | GitHub | ArXiv | XHS | WeChat",
      "event": "What happened at this beat.",
      "note": "Optional sharp editorial annotation"
    }
  ],
  "whois": [
    {
      "name": "Person or Org Name",
      "role": "Author / Founder / Lab",
      "handle": "@handle or github.com/user",
      "summary": "Verified track record from GitHub / Semantic Scholar / public receipts.",
      "signals": ["GitHub: 12 repos", "h-index: 4", "Commit email: foo@bar.edu"]
    }
  ],
  "receipts": [
    {
      "source": "github | hn | arxiv | reddit | x | xhs | local",
      "title": "Descriptive link title",
      "url": "https://...",
      "quote": "Exact verbatim line that anchors the finding"
    }
  ],
  "open_unknowns": [
    "Explicit list of claims not yet verifiable from public or local receipts."
  ],
  "sources_used": ["hn", "github", "arxiv", "reddit", "local"]
}
```
