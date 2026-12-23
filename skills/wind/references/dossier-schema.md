# `wind.dossier.v1` JSON Schema

Pass a JSON file matching this structure to `wind compile <file.json>` (or pipe via `wind compile -`) to generate both `.wind.md` (AI Context Pack) and `.dossier.html` (Human Hammer Pack).

```json
{
  "schema": "wind.dossier.v1",
  "slug": "short-kebab-slug",
  "title": "Sharp Editorial Headline (Contrast Claim vs. Reality)",
  "subtitle": "1-sentence factual scope: sources swept + timeframe",
  "category": "ACADEMIC CHECK | CODE PALETTE | VC / STARTUP | LIVE DRAMA",
  "verdict_badge": "SHORT PUNCHY BADGE (e.g. TWO-TIER AI FEAR / UNPROVEN RASHOMON / VERIFIED CRACKED)",
  "verdict_tone": "fraud | hype | caution | legit",
  "confidence": "HIGH | MEDIUM | EARLY",
  "tldr_facts": "2-3 sentences of pure factual ground truth: what strictly happened (stripped of hype/emotion).",
  "tldr_narrative": "2-3 sentences capturing mainstream media framing AND dominant community mood/emotion (fear, despair, mockery, polarization — read straight from comments!).",
  "roast_verdict": "1-3 punchy, evidence-locked sentences. Cold irony > insults. Zero RLHF hedging.",
  "stats": [
    { "label": "METRIC NAME", "value": "3.2M views", "delta": "vs. 0 reproducible benchmarks" }
  ],
  "palette": [
    {
      "aspect": "Core Tension / Controversy",
      "tag": "SENTIMENT | OVERCLAIM | PRIOR ART | UNPROVEN | VERIFIED",
      "narrative": "How mainstream media, fans, or the subject frames it (alias: `dream`).",
      "narrative_ref": "Source label or timestamp",
      "facts": "Verified factual receipts, primary numbers, or exact quotes (alias: `reality`).",
      "facts_ref": "URL / SHA / paper citation"
    }
  ],
  "timeline": [
    {
      "time": "2026-12-21 14:00",
      "window": "2026-12-18 → 2026-12-21",
      "actor": "Subject / Critic / Media",
      "source": "X | HN | GitHub | ArXiv | Zhihu | Weibo",
      "event": "Chronological beat (MANDATORY in --strict mode).",
      "note": "Scene summary from the native timeline window (scene_summary_zh) — what the room was like THEN.",
      "mood_label": "高度质疑与拆台主导",
      "controversy_index": 62,
      "quote": { "text": "Exact pushback quote from that window", "author": "@critic", "source": "x", "url": "https://..." },
      "voices": ["@karpathy", "pg"],
      "url": "https://lead-signal-url",
      "receipts": ["https://..."]
    }
  ],
  "timeline_source": { "schema": "wind.timeline.v1", "windows": ["...native `wind timeline` payload (alias: native_timeline); with --strict every beat url / quote.url / receipts[] must exist inside it..."] },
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
