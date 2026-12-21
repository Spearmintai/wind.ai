<p align="center">
  <img alt="Wind.ai — The First Real-World Super Input Engine for AI Agents" src="./assets/wind-hero.svg" width="100%">
</p>

<h3 align="center">The First Real-World Super Input Engine for AI Agents</h3>
<p align="center"><em>Your agent is 6 months behind reality. Give it your live internet speed.</em></p>

<p align="center">
  <a href="https://spearmintai.github.io/wind.ai/"><strong>Live Homepage</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#quick-install"><strong>Quick Install</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#live-drama-radar-wind-hot"><strong>Live Hot Radar</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#live-showcases"><strong>Showcases</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#mcp-server-setup"><strong>MCP Server</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <img alt="Node.js 20+" src="https://img.shields.io/badge/Node.js-20%2B-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Zero Dependencies" src="https://img.shields.io/badge/Dependencies-0-00C7B7?style=flat-square">
  <img alt="MCP Native" src="https://img.shields.io/badge/MCP-Stdio%20Native-FF8A2B?style=flat-square">
  <img alt="Works with Claude Code, Codex, Cursor, Gemini CLI" src="https://img.shields.io/badge/Agents-Claude%20Code%20%7C%20Codex%20%7C%20Cursor%20%7C%20Gemini%20CLI-6E40C9?style=flat-square">
  <img alt="License Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-E3B341?style=flat-square">
</p>

---

## Why Wind?

**You don't need another agent. Your coding agent needs live reality.**

- **Knowledge cutoffs blind your AI:** The last **72 hours to 6 months** — viral launches, open-source copycat drama, academic scoops, VC rumors — hold 99% of the decision alpha.
- **Traditional AI search (Exa / Perplexity / Google) crawls stale SEO static pages:** They read the press release and miss the reply guys tearing it apart.
- **Real human truth lives in live social tension:** HackerNews pushback comments, GitHub Issues & commit `.patch` headers, ArXiv preprints, Zhihu / Baidu / Bing live threads, X quote-tweets, Xiaohongshu comments, and the exact browser tabs *you* just read.

**Wind** plugs into **Claude Code, Codex, Cursor, Gemini CLI, and Claude Desktop** (both as an Agent Skill **and** a native stdio MCP server) and compiles every live investigation into **Dual Payloads**:

1. **For your AI — `.wind/packs/<slug>.wind.md` (AI Context Pack):** Zero-fluff Entity Graph, Verified Timeline, Contradiction Palette, Hard Receipts, and explicit Open Unknowns. Mount it straight into downstream reasoning.
2. **For humans — `.wind/packs/<slug>.dossier.html` (Hammer Pack / 锤锤包):** Single-file, offline-ready dark editorial page with:
   - **Dream vs. Reality / Split Toggle** (press **`D`** to flip)
   - **1-Click `<canvas>` PNG Share Cards**: **1200×630 Landscape** (for X & GitHub) + **900×1400 Vertical Poster** (for WeChat Groups & Xiaohongshu)
   - **1-Click Copy for X / WeChat**, **EN / 中 Toggle**, and strict evidence-locked **Savage Roast Verdict** (`--strict` enforces anchored `receipts[]`, explicit `open_unknowns[]`, and rejects banned RLHF hedging phrases).

---

## Live Showcases

### 1. Academic Fact-Check: `"I've Solved JEPA"` (~12M Views) — Audited in 5 Seconds (0 API Keys)

<p align="center">
  <img alt="Wind.ai Showcase: Junhan Sun Solved JEPA 5-Second Audit" src="./assets/showcase-jepa-card.svg" width="100%">
</p>

Running `wind sweep "Junhan Sun JEPA"` + `wind palette` + `wind whois DavidSunok` with **0 API keys** surfaced:
- **0 new code / 0 weights** released 6 days after the Dec 13 announcement (`open_solved_jepa` repos are unaffiliated community guesses).
- Independent replication ([`Spirtxiaoqi7/Sun-JEPA-Reappear`](https://github.com/Spirtxiaoqi7/Sun-JEPA-Reappear)): weak baseline jumps **3/300 → 227/300**, **but on a stronger baseline: 296/300 without SADL vs. 292/300 with SADL**.
- Unseen real objects in the primary InSpatio report (`arXiv:2612.21930v1`): **50% (20/40) vs. 80% (32/40) for π₀.₅** — real edge is **9.5ms vs. 68.6ms** latency.
- Caught same-day [`zju3dv/INTACT-JEPA#16`](https://github.com/zju3dv/INTACT-JEPA/issues/16) (clean training path reproducibility gap) + extracted GitHub repos & `.patch` commit metadata via `wind whois`.

### 2. Code Palette (`PearAI vs. Continue.dev`) & Hype vs. Receipts (`DeepSeek-R1 $6M Myth`)

<p align="center">
  <img alt="Wind.ai Code Palette and DeepSeek $6M Cost Check Showcases" src="./assets/showcase-palette-pair.svg" width="100%">
</p>

> All 3 showcase dossiers are included under [`examples/`](./examples/) and compiled under [`examples/compiled/`](./examples/compiled/) — run `npm run examples` or `wind compile examples/junhan-sun-jepa-live-check.json --strict --open`.

---

## Quick Install

**0 external npm dependencies · 0 API keys required** (pure Node.js 20+ ESM).

### Claude Code · Codex · Cursor · Gemini CLI
```bash
# Universal Agent Skills CLI (Claude Code, Codex, Cursor)
npx skills add Spearmintai/wind.ai -g

# Claude Code Plugin Marketplace
claude plugin marketplace add Spearmintai/wind.ai
claude plugin install wind@wind-skills

# Gemini CLI Extension
gemini extensions install https://github.com/Spearmintai/wind.ai
```

### Standalone CLI (From Source or `npx`)
```bash
git clone https://github.com/Spearmintai/wind.ai.git
cd wind.ai
npm link          # exposes `wind` and `wind-ai` globally
wind doctor
```

---

## Live Drama Radar (`wind hot`)

Internet drama cools down in 48 hours. Run `wind hot --pretty` to scan **HackerNews controversies (high comment-to-point debate ratio)**, **fast-rising GitHub repos today (★/hr velocity)**, **fresh ArXiv CS.AI papers**, and **Zhihu/CN tech pulse** in parallel:

```bash
wind hot --hours 24 --top 5 --pretty
```

It prints the Top 5 hottest debates happening **right now**, each with a ready-to-run `wind sweep "..."` command so you can compile a Hammer Dossier hours before secondary blogs wake up.

---

## CLI Reference

```bash
# 1. Live Drama & Controversy Radar
wind hot --hours 24 --pretty

# 2. Ranked federated sweep (HN stories+comments, GitHub repos+issues, ArXiv+S2, Bing RSS, Baidu, Zhihu, local memory)
wind sweep "Junhan Sun JEPA" --since 7d --pretty
wind sweep "DeepSeek R1" --pretty

# 3. Deep Code / Claim Palette (recursive file tree overlap, dependency Jaccard, license mismatch, commit timeline)
wind palette trypear/pearai-submodule continuedev/continue

# 4. Whois public track-record probe (GitHub profile + repos + masked commit provenance + Semantic Scholar + HN)
wind whois DavidSunok

# 5. Local browsing memory bridge (read-only Chrome/Edge/Brave SQLite via Node 22.13+ `node:sqlite` + ~/.wind/recent.jsonl)
wind recent --hours 24 --pretty
wind ingest ./group-chat.txt --source wechat

# 6. Strict Dual-Payload compile (.wind.md + dossier.html with 1-click PNG cards)
wind compile examples/deepseek-r1-6m-cost-check.json --strict --open
```

---

## MCP Server Setup (`wind mcp`)

Wind ships a **zero-dependency stdio MCP server** exposing `wind_hot`, `wind_sweep`, `wind_palette`, `wind_whois`, `wind_recent`, and `wind_compile`.

Add to Claude Code, Cursor (`.cursor/mcp.json`), Codex, or Claude Desktop:
```json
{
  "mcpServers": {
    "wind": {
      "command": "node",
      "args": ["/path/to/wind/bin/wind.mjs", "mcp"]
    }
  }
}
```
*(Or `"command": "wind", "args": ["mcp"]` after `npm link` / global install.)*

---

## Optional: Cloud Gateway & Zero-CAPTCHA Chrome Bridge

| Layer | Built-in Zero-Config (0 Keys) | Optional Plug-In Upgrade |
|---|---|---|
| **Public Deep-Water** | HN Algolia (stories + comments), GitHub API (repos, recursive trees, issues, masked commit metadata), ArXiv + Semantic Scholar, Reddit (best-effort) | `GITHUB_TOKEN` (5,000 req/hr) |
| **Web & Chinese Live Intel** | `cn.bing.com` RSS/HTML + Baidu SERP (Zhihu/Weibo/news) + direct HTML reader + Jina fallback | `TAVILY_API_KEY`, `JINA_API_KEY` |
| **Social Tension (X / XHS)** | Passive Chrome Extension (`extension/`) snapshots public tabs *you* open with **0 CAPTCHAs & 0 bot blocks** (authenticated via `~/.wind/bridge-token`) | `SOCIALDATA_API_KEY` / `TWITTERAPI_IO_KEY` (X), `TIKHUB_API_KEY` (Xiaohongshu), or `WIND_API_URL` (`gateway/server.mjs`) |
| **Private Memory** | Safe read-only Chrome/Edge/Brave History (Node 22.13+ `node:sqlite`), `~/.wind/recent.jsonl`, `wind ingest` | `WE2API_URL` (WeChat group stream) |

```bash
npm run gateway   # http://127.0.0.1:8787 (serves /health, /api/sweep, /api/whois, /api/ingest/local)
```

---

## Testing & Contributing

```bash
npm test
npm run examples
```

See [CONTRIBUTING.md](./CONTRIBUTING.md). Licensed under [Apache-2.0](./LICENSE).
