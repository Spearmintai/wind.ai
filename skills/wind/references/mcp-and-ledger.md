# Wind v2.4 — 16 Native MCP Tools & Persistent World Ledger

Mount Wind as a zero-dependency stdio MCP server (`wind mcp`) in Claude Code, Cursor, Codex, or Claude Desktop:

```json
{
  "mcpServers": {
    "wind": {
      "command": "wind",
      "args": ["mcp"]
    }
  }
}
```

## Exposed Tools (16)

| Tool | Purpose |
|---|---|
| `wind_research` | ⭐ DEFAULT one-shot for ANY research / investigation: deep sweep + Sentiment Pulse + 风评 + identity + **native time-truncated timeline** (`timeline.windows[]` scenes) + chronology anchors |
| `wind_timeline` | Native time-series timeline: time-truncated search PER WINDOW (HN `created_at_i`, GitHub `created:`, X `since:/until:`, ArXiv `submittedDate:`) + scene reconstruction per window (mood at that time, top voices, quotes, receipts), anchors (Day 0/Peak/Latest), inflections. `include_beats: true` returns ready Chronicle beats |
| `wind_hot` | Live Drama & Controversy Radar (HN debate ratio, GitHub ★/hr surge, Zhihu, ArXiv, Weibo Hot) |
| `wind_feed` | ByteDance-style Personalized "For You" Feed + Cross-Source Resonance clustering |
| `wind_sweep` | Federated live sweep (+ `deep: true` auto-drills comment trees & calculates `sentiment_pulse`) |
| `wind_thread` | Extract full comment tree + `sentiment_pulse` (HN, GitHub Issue/PR, OpenReview, X, XHS) |
| `wind_read` | Direct HTML / Jina clean article text extractor (clean WeChat Official Account parser built in) |
| `wind_palette` | Side-by-side repo/URL comparison (+ `deep: true` AST variable-agnostic clone detector) |
| `wind_diff` | Snapshot & line-diff any URL or GitHub repo in World Ledger to catch stealth edits |
| `wind_ledger` | Search persistent SQLite FTS5 World Ledger (`search` / `graph` / `stats`) |
| `wind_whois` | Public track-record probe (GitHub repos/masked provenance, Semantic Scholar, ArXiv, HN) + embedded `reputation` (风评) block |
| `wind_rep` | Public Reputation (风评) engine: score 0–100, verdict badge, dominant mood, platform breakdown, representative quotes, receipts & caveats |
| `wind_level` | Insider Level Check (这玩意到底啥水平 / 圈内人怎么评价): deep sweep → HN / GitHub Issue / OpenReview threads → support vs skeptical stance mix + 风评 → graded verdict (`frontier|solid|incremental|questionable|hype|insufficient`) with quotes, receipts, `what_would_settle_it` follow-ups |
| `wind_recent` | Read local Chrome/Edge/Brave recent history + `~/.wind/recent.jsonl` |
| `wind_watch_once` | Run one 7×24 Sentinel tick + optional daily briefing dispatch |
| `wind_catchup` | Offline Catch-Up Engine: 90-day chronological world-delta pack (`catchup.wind.md`) |
| `wind_compile` | Strict Chronicle + Facts vs Narrative Dual-Payload compiler (`.wind.md` + `dossier.html`); `timeline` arg attaches a native timeline for scene rendering + beat-URL verification |

## Using the World Ledger Across Sessions
Every `wind sweep`, `wind timeline`, `wind feed`, `wind catchup`, and `wind ingest` automatically upserts signals and entity co-mentions into `~/.wind/ledger.sqlite` (FTS5 indexed). Before sweeping from scratch, check what you already captured:
```bash
wind ledger search "GPT-Ada"
wind ledger graph
wind ledger stats
```
