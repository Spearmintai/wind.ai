<p align="center">
  <img alt="Wind.ai — The First Real-World Super Input Engine for AI Agents" src="./assets/wind-hero.svg" width="100%">
</p>

<h3 align="center">The First Real-World Super Input Engine for AI Agents (v2.0)</h3>
<p align="center"><em>ByteDance-style personalized live feed · 7×24 Watch Clock &amp; multi-channel push · SQLite FTS5 World Ledger · AST code clone Palette · Deep comment-tree &amp; OpenReview crawler · WeChat Official Accounts &amp; RSS · 90-day Offline Catch-Up · Wind Studio workbench · 13 native MCP tools.</em></p>

<p align="center">
  <a href="https://spearmintai.github.io/wind.ai/"><strong>Live Homepage</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#quick-install"><strong>Quick Install</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#whats-inside-wind-v20-7-agent-subsystems"><strong>7 Subsystems</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#bytedance-style-feed--7x24-watch-clock"><strong>Feed &amp; Watch Clock</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#mcp-server-setup-12-native-tools"><strong>12 MCP Tools</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <img alt="Version 2.0.0" src="https://img.shields.io/badge/Version-2.0.0-FF8A2B?style=flat-square">
  <img alt="Node.js 20+" src="https://img.shields.io/badge/Node.js-20%2B-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Zero Dependencies" src="https://img.shields.io/badge/Dependencies-0-00C7B7?style=flat-square">
  <img alt="13 Native MCP Tools" src="https://img.shields.io/badge/MCP-13%20Native%20Tools-6E40C9?style=flat-square">
  <img alt="License Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-E3B341?style=flat-square">
</p>

---

## Why Wind v2.0?

**You don't need another agent. Your coding agent needs a full Real-World Input OS.**

Naked AI agents (and static SEO search APIs like Exa/Perplexity) are blind to:
- **What just exploded across 3 platforms 20 minutes ago** (before you even know what keyword to search!)
- **The actual room mood in comment trees** (fear, despair, two-tier AI backlash, skepticism, peer-review weaknesses)
- **Stealth edits, deleted claims, and variable-renamed code forks**
- **Your own browsing tabs and private group-chat drops**

**Wind v2.0** injects **7 full real-world subsystems** into **Claude Code, Codex, Cursor, Gemini CLI, and Claude Desktop** — with **0 external npm dependencies** and **0 required API keys**.

---

## What's Inside Wind v2.0 (7 Agent Subsystems)

| # | Subsystem | What It Gives Your Agent (That Naked Agents Cannot Do) | Core Commands |
|---|---|---|---|
| **1** | **ByteDance-Style Personalized Feed & Watch Clock** | Learns interests passively from local Chrome/Edge titles + 👍/👎 feedback, detects **Cross-Source Resonance** (2+ platforms surging simultaneously), and pushes breaking alerts + scheduled daily briefings to **Feishu / WeCom / DingTalk / Telegram / Discord / Slack / Desktop**. | `wind feed --pretty`<br>`wind watch --daily "09:00,21:00" --desktop` |
| **2** | **Deep Comment-Tree & Sentiment Pulse Engine** | Drills into full **HN comment trees**, **GitHub Issue/PR threads**, **OpenReview official peer-review scores**, **X replies/quotes**, and **Xiaohongshu comments**, automatically computing bilingual room mood (`fear_despair`, `skepticism`, `anger`, `mockery`, `polarized`). | `wind sweep "<q>" --deep`<br>`wind thread <url-or-id>`<br>`wind read <url>` |
| **3** | **Persistent SQLite FTS5 World Ledger & Entity Graph** | Automatically indexes every sweep, feed, and chat drop into `~/.wind/ledger.sqlite` (FTS5 full-text + `@handle` / `repo` / `arXiv` co-mention graph) so your agent builds cumulative real-world memory across sessions. | `wind ledger search "<q>"`<br>`wind ledger graph` |
| **4** | **Stealth-Edit Snapshot Diff (`wind diff`)** | Snapshots any URL or GitHub `owner/repo` (README, description, license, latest commit SHA) in the World Ledger and computes line-by-line diffs whenever someone stealth-edits claims or force-pushes. | `wind diff <url-or-owner/repo>` |
| **5** | **AST Variable-Agnostic Code Clone Palette** | Strips comments/literals, normalizes identifiers while preserving control-flow k-gram fingerprints — catching **renamed code clones** (`structural_similarity` vs `raw_token_similarity`), recursive 400-path overlap, dependency Jaccard, and license swaps. | `wind palette <repoA> <repoB> --deep` |
| **6** | **Wind Studio Local Web Workbench** | Bloomberg-terminal-style dark web UI on `127.0.0.1:3399`: For You Feed (live 👍/👎 weight training), Hot Radar, Deep Sweep + Sentiment Pulse, World Ledger FTS5 + Snapshot Diff, Watch Clock & Push panel, and Dossier Gallery. | `wind studio --open` |
| **7** | **Chronicle-First Dual-Payload Compiler + 6 Playbooks** | Strictly enforces **Chronicle (`timeline[]`)** + **Facts vs. Narrative/Sentiment (`事实像 vs 风向/媒体向`)** + anti-RLHF-slop validation → outputs `.wind.md` AI Context Pack + offline `dossier.html` with **1200×630 X PNG** & **900×1400 WeChat/XHS Poster PNG**, guided by 6 specialized playbooks (`skills/wind/playbooks/`). | `wind compile <file.json> --strict --open` |

---

## ByteDance-Style Feed & 7×24 Watch Clock

Stop manually searching to find out what happened today. Let Wind hunt for you and tap your shoulder first:

```bash
# 1. Personalized "For You" feed (learns from Chrome/Edge titles + detects Cross-Source Resonance)
wind feed --pretty --save-brief

# 2. Train your interest profile in 1 second
wind feed like "world models"
wind feed like "openai"
wind feed mute "crypto"

# 3. Configure push channel (Feishu / WeCom / DingTalk / Telegram / Discord / Slack) & start 7x24 Watch Clock!
wind config set feishuWebhook "https://open.feishu.cn/open-apis/bot/v2/hook/..."
wind watch --interval 15 --daily "09:00,21:00" --desktop

# 4. Or open the visual Bloomberg-style workbench in your browser
wind studio --open
```

---

## Quick Install

**0 external npm dependencies · self-contained skill runtime bundled inside `skills/wind/scripts/`** (pure Node.js 20+, Node 22.13+ recommended for built-in `node:sqlite` World Ledger & Chrome History).

```bash
# Universal Agent Skills CLI (Claude Code, Codex, Cursor) — works immediately out of the box!
npx skills add Spearmintai/wind.ai -g

# Claude Code Plugin Marketplace
claude plugin marketplace add Spearmintai/wind.ai
claude plugin install wind@wind-skills

# Gemini CLI Extension
gemini extensions install https://github.com/Spearmintai/wind.ai

# Standalone CLI from source
git clone https://github.com/Spearmintai/wind.ai.git
cd wind.ai
npm link          # exposes `wind` and `wind-ai` globally
wind doctor
```

---

## Live Showcases

<p align="center">
  <img alt="Wind.ai Showcase: Junhan Sun Solved JEPA 5-Second Audit" src="./assets/showcase-jepa-card.svg" width="100%">
</p>

<p align="center">
  <img alt="Wind.ai Code Palette and DeepSeek $6M Cost Check Showcases" src="./assets/showcase-palette-pair.svg" width="100%">
</p>

> All 3 showcase dossiers live in [`examples/`](./examples/) and [`examples/compiled/`](./examples/compiled/) — run `npm run examples` or open them on the [Live Homepage](https://spearmintai.github.io/wind.ai/).

---

## MCP Server Setup (13 Native Tools)

Wind ships a **zero-dependency stdio MCP server** exposing **13 tools**: `wind_hot`, `wind_feed`, `wind_sweep`, `wind_thread`, `wind_read`, `wind_palette`, `wind_diff`, `wind_ledger`, `wind_whois`, `wind_recent`, `wind_watch_once`, `wind_catchup`, and `wind_compile`.

Add to Claude Code, Cursor (`.cursor/mcp.json`), Codex, or Claude Desktop:
```json
{
  "mcpServers": {
    "wind": {
      "command": "node",
      "args": ["/path/to/wind.ai/bin/wind.mjs", "mcp"]
    }
  }
}
```

---

## Optional Keys & Cloud Gateway

Everything above works with **0 API keys** on HackerNews (stories + comment trees), GitHub (repos, recursive trees, AST code diff, issues), ArXiv, Semantic Scholar, OpenReview API v2, Bing RSS, Baidu/Zhihu, **WeChat Official Accounts (`mp.weixin.qq.com` clean parser + `site:mp.weixin.qq.com` search + subscribed RSS/WeWe-RSS feeds via `wind feeds add`)**, local Chrome/Edge History, and chat exports (`wind ingest` supports WeChat, Slack, Discord, Telegram, ChatGPT, Claude).

**Offline Catch-Up (90-day World Delta):**
```bash
wind catchup "AI agents" --since 90d --pretty   # -> ~/.wind/catchups/ai-agents-catchup.wind.md
```

Add optional keys in `~/.wind/config.json` (`wind config set <key> <value>`) to unlock full social firehose:
- **`twitterApiIoKey`** (`twitterapi.io`) or **`socialDataApiKey`** (`socialdata.tools`) — X Latest, Replies, Quote Tweets & User Timelines
- **`tikhubApiKey`** (`tikhub.io`) — Xiaohongshu notes + top comments, Weibo search + Weibo Hot Search board
- **`githubToken`** (`github.com/settings/tokens`, free) — raises GitHub rate limit from 60 → 5,000 req/hr
- **`feishuWebhook` / `wecomWebhook` / `dingtalkWebhook` / `telegramBotToken` + `telegramChatId` / `discordWebhook` / `slackWebhook`** — 7×24 Watch Clock push delivery

```bash
npm run gateway   # self-hostable hardened gateway (LRU cache + per-IP rate limit + Dockerfile)
```

---

## Testing & Contributing

```bash
npm test
npm run examples
```

See [CONTRIBUTING.md](./CONTRIBUTING.md). Licensed under [Apache-2.0](./LICENSE).
