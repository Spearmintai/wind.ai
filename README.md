<p align="center">
  <img alt="Wind.ai — The First Real-World Super Input Engine for AI Agents" src="./assets/wind-hero.svg" width="100%">
</p>

<h3 align="center">The First Real-World Super Input Engine for AI Agents (v2.4)</h3>
<p align="center"><em>ByteDance-style personalized live feed · 7×24 Watch Clock &amp; multi-channel push · Native time-truncated timeline (per-window scenes: mood, voices, quotes) · Public Reputation / 风评 engine · SQLite FTS5 World Ledger · AST code clone Palette · Deep comment-tree &amp; OpenReview crawler · WeChat Official Accounts &amp; RSS · 90-day Offline Catch-Up · Wind Studio workbench · 17 native MCP tools · Hosted accounts &amp; credits gateway.</em></p>

<p align="center">
  <a href="https://spearmintai.github.io/wind.ai/"><strong>Live Homepage</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#quick-install"><strong>Quick Install</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#whats-inside-wind-v22-8-agent-subsystems"><strong>8 Subsystems</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#bytedance-style-feed--7x24-watch-clock"><strong>Feed &amp; Watch Clock</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#public-reputation--风评-engine-wind-rep"><strong>风评 Reputation</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#mcp-server-setup-17-native-tools"><strong>17 MCP Tools</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#optional-keys--cloud-gateway-accounts--credits"><strong>Cloud &amp; Credits</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <img alt="Version 2.4.0" src="https://img.shields.io/badge/Version-2.4.0-FF8A2B?style=flat-square">
  <img alt="Node.js 20+" src="https://img.shields.io/badge/Node.js-20%2B-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Zero Dependencies" src="https://img.shields.io/badge/Dependencies-0-00C7B7?style=flat-square">
  <img alt="16 Native MCP Tools" src="https://img.shields.io/badge/MCP-16%20Native%20Tools-6E40C9?style=flat-square">
  <img alt="License Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-E3B341?style=flat-square">
</p>

---

## Why Wind v2.4?

**You don't need another agent. Your coding agent needs a full Real-World Input OS.**

**Use Wind for anything that needs search or investigation** — not just breaking news. How did X go viral? What do people really think of this founder / company / product? Is this repo or tool worth switching to? Who's winning in a market right now? Who is this person? Is this paper's claim real? If a bare Google / Exa / RAG lookup would give you SEO pages and vibes, Wind is the better default engine: it sweeps live primary sources *and the argument around them*, then locks every claim to a receipt.

**What people actually reach for it for:**

| Situation | Command |
|---|---|
| **How did they go viral?** — an analysis case: ≈885 → 13.6K stars in 9 days, rebuilt window by window ([teardown](./examples/compiled/hypit-growth-path.dossier.html) · [gene extraction](./examples/hypit-growth/hypit-growth-genes.md)) | `wind timeline "Hypit" --from 2026-09-01 --to 2026-12-24 --buckets 30` |
| **Drama check / 吃瓜** — is the viral claim real? ([example](./examples/compiled/junhan-sun-jepa-live-check.dossier.html)) · [**Drama Hall of Fame: 20 famous cases**](./examples/compiled/hall-of-fame.html) | `wind sweep "<claim>" --deep` → `wind compile --strict` |
| **Catch up / 补齐网速** — your model stopped at its cutoff; pack the last 90 days into a world-delta context pack | `wind catchup "AI agents" --since 90d` |
| **Who is this person? 风评?** — identity + public-reputation score with receipts | `wind whois "<name>"` · `wind rep "<name>"` |
| **What level is this really? 圈内人怎么评价** — drills HN / GitHub Issue / OpenReview threads → support vs skeptical mix + 风评 → graded verdict + what would settle it | `wind level "<thing>" --pretty` |
| **Clone check / 鉴抄** — fork or original? AST variable-agnostic clone detection ([example](./examples/compiled/pearai-vs-continue-palette.dossier.html)) | `wind palette <A> <B> --deep` |
| **Stealth edits / 盯偷改** — snapshot now, diff later, or get pushed when it moves | `wind diff <url>` · `wind watch --interval 15` |
| **Anything that needs search** — one shot: sweep + sentiment + 风评 + whois + native timeline | `wind research "<query>"` |

Naked AI agents (and static SEO search APIs like Exa/Perplexity) are blind to:
- **What just exploded across 3 platforms 20 minutes ago** (before you even know what keyword to search!)
- **The actual room mood in comment trees** (fear, despair, two-tier AI backlash, skepticism, peer-review weaknesses)
- **What the public really thinks of a person / founder / project (风评)** — with receipts, not vibes
- **Stealth edits, deleted claims, and variable-renamed code forks**
- **Your own browsing tabs and private group-chat drops**

**Wind v2.2** injects **8 full real-world subsystems** into **Claude Code, Codex, Cursor, Gemini CLI, and Claude Desktop** — with **0 external npm dependencies** and **0 required API keys**.

---

## What's Inside Wind v2.2 (8 Agent Subsystems)

| # | Subsystem | What It Gives Your Agent (That Naked Agents Cannot Do) | Core Commands |
|---|---|---|---|
| **1** | **ByteDance-Style Personalized Feed & Watch Clock** | Learns interests passively from local Chrome/Edge titles + 👍/👎 feedback, detects **Cross-Source Resonance** (2+ platforms surging simultaneously), and pushes breaking alerts + scheduled daily briefings to **Feishu / WeCom / DingTalk / Telegram / Discord / Slack / Desktop**. | `wind feed --pretty`<br>`wind watch --daily "09:00,21:00" --desktop` |
| **2** | **Deep Comment-Tree & Sentiment Pulse Engine** | Drills into full **HN comment trees**, **GitHub Issue/PR threads**, **OpenReview official peer-review scores**, **X replies/quotes**, and **Xiaohongshu comments**, automatically computing bilingual room mood (`fear_despair`, `skepticism`, `anger`, `mockery`, `polarized`). | `wind sweep "<q>" --deep`<br>`wind thread <url-or-id>`<br>`wind read <url>` |
| **3** | **Persistent SQLite FTS5 World Ledger & Entity Graph** | Automatically indexes every sweep, feed, and chat drop into `~/.wind/ledger.sqlite` (FTS5 full-text + `@handle` / `repo` / `arXiv` co-mention graph) so your agent builds cumulative real-world memory across sessions. | `wind ledger search "<q>"`<br>`wind ledger graph` |
| **4** | **Stealth-Edit Snapshot Diff (`wind diff`)** | Snapshots any URL or GitHub `owner/repo` (README, description, license, latest commit SHA) in the World Ledger and computes line-by-line diffs whenever someone stealth-edits claims or force-pushes. | `wind diff <url-or-owner/repo>` |
| **5** | **AST Variable-Agnostic Code Clone Palette** | Strips comments/literals, normalizes identifiers while preserving control-flow k-gram fingerprints — catching **renamed code clones** (`structural_similarity` vs `raw_token_similarity`), recursive 400-path overlap, dependency Jaccard, and license swaps. | `wind palette <repoA> <repoB> --deep` |
| **6** | **Wind Studio Local Web Workbench** | Bloomberg-terminal-style dark web UI on `127.0.0.1:3399`: For You Feed (live 👍/👎 weight training), Hot Radar, Deep Sweep + Sentiment Pulse, World Ledger FTS5 + Snapshot Diff, Watch Clock & Push panel, and Dossier Gallery. | `wind studio --open` |
| **7** | **Native Time-Series Timeline (`wind timeline`) + Chronicle-First Dual-Payload Compiler + 7 Playbooks** | Time-truncated search like a search engine's date filter — but **per window** (HN Algolia `created_at_i` range, GitHub `created:start..end`, X `since:/until:`, ArXiv `submittedDate:[…]`; Reddit/web/公众号 bucketed by `published_at`). Each window reconstructs the **real scene at that time**: mood/sentiment then, controversy index, top voices, top signals, pushback quotes, receipts — plus anchors (Day 0 / Peak / Latest) and inflections (mood shifts, spikes). The Chronicle is **native, not post-hoc sorted**: `--strict` enforces **Chronicle (`timeline[]`)** + **Facts vs. Narrative/Sentiment (`事实像 vs 风向/媒体向`)** + anti-RLHF-slop + **receipt-URL verification** (`dossier.sweep_urls`, `--sweep <sweep.json>`, World Ledger) + **native timeline verification** (`--timeline <timeline.json>`; beat URLs must exist in the timeline) → `.wind.md` AI Context Pack + offline `dossier.html` with **1200×630 X PNG** & **900×1400 WeChat/XHS Poster PNG**, guided by playbooks (`skills/wind/playbooks/`, starting with `general-investigation.md`). | `wind timeline "<q>" --since 90d --beats --pretty`<br>`wind compile <file.json> --strict --timeline <timeline.json> --open` |
| **8** | **Public Reputation / 风评 Engine + Hosted Accounts Gateway** | During any research, `wind rep "<name>"` (and `wind whois`, which embeds it) reads how the public actually receives a person/project across HN, Web (CN+EN), 微信公众号, Reddit (+ X / 小红书 / 微博 with keys): **reputation score 0–100**, verdict badge (口碑良好 / 褒贬不一 / 争议巨大 / 风评受损), platform breakdown, representative quotes, clickable receipts & evidence caveats. The bundled gateway adds **hosted accounts**: `POST /api/signup` → `wind_live_…` key + free credits, per-call credit deduction, `X-Wind-Credits-Remaining`, HTTP **402 + top-up wall**, redeem codes and an HMAC-signed top-up webhook. | `wind rep "<name>"`<br>`wind whois "<name>"`<br>`npm run gateway` |

---

## Public Reputation / 风评 Engine (`wind rep`)

Ask Wind "这个人风评怎么样？" and get an evidence-locked answer instead of vibes:

```bash
wind rep "karpathy"
wind whois "Junhan Sun"          # whois output now embeds a full `reputation` block (skip with --no-rep)
```

Returns `wind.reputation.v1`:
- `reputation_score` (0–100) + `verdict` (`positive` / `mixed` / `polarized` / `negative` / `neutral` / `insufficient`) + `verdict_badge` (e.g. `🟡 褒贬不一`)
- `dominant_label_zh` / `controversy_index` / `evidence_strength` (`low` / `medium` / `high`)
- `platform_breakdown` — where the praise and criticism live (Hacker News · Web/Bing/Baidu · 微信公众号 · Reddit · X · 小红书/微博)
- `representative_quotes` — sharpest praise and pushback, each with its `url`
- `receipts[]`, `caveats[]`, `summary_zh` / `summary_en`

**Honest limits:** 风评 is the **emotional distribution of public signals, not a factual ruling** — every verdict ships with clickable receipts and caveats. Without `twitterApiIoKey` / `tikhubApiKey`, X and 小红书/微博 samples are missing (listed in `sources_unconfigured`). Small samples return `insufficient` rather than a forced verdict.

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

> The showcase dossiers live in [`examples/`](./examples/) and [`examples/compiled/`](./examples/compiled/) — browse the **[Drama Hall of Fame](./examples/compiled/hall-of-fame.html)** (20 famous cases, receipt-locked) or open them on the [Live Homepage](https://spearmintai.github.io/wind.ai/).

---

## MCP Server Setup (17 Native Tools)

Wind ships a **zero-dependency stdio MCP server** exposing **17 tools**: `wind_research` (one-shot default for anything, now including a native time-truncated timeline), `wind_timeline` (time-truncated search per window + scene reconstruction, optional Chronicle beats), `wind_hot`, `wind_feed`, `wind_sweep`, `wind_thread`, `wind_read`, `wind_palette`, `wind_diff`, `wind_ledger`, `wind_whois`, `wind_rep`, `wind_level` (insider level check — 这玩意到底啥水平 / 圈内人怎么评价), `wind_recent`, `wind_watch_once`, `wind_catchup`, and `wind_compile`.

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

## Optional Keys & Cloud Gateway (Accounts + Credits)

Everything above works with **0 API keys** on HackerNews (stories + comment trees), GitHub (repos, recursive trees, AST code diff, issues), ArXiv, Semantic Scholar, OpenReview API v2, Bing RSS, Baidu/Zhihu, **WeChat Official Accounts (`mp.weixin.qq.com` clean parser + `site:mp.weixin.qq.com` search + subscribed RSS/WeWe-RSS feeds via `wind feeds add`)**, local Chrome/Edge History, and chat exports (`wind ingest` supports WeChat, Slack, Discord, Telegram, ChatGPT, Claude).

**Offline Catch-Up (90-day World Delta):**
```bash
wind catchup "AI agents" --since 90d --pretty   # -> ~/.wind/catchups/ai-agents-catchup.wind.md
```

Add optional keys in `~/.wind/config.json` (`wind config set <key> <value>`) to unlock full social firehose:
- **`sorsaApiKey`** or **`WIND_SORSA_API_KEY`** opts into Sorsa for X reads and takes precedence over the other X keys. Each search or timeline sends one query or handle. Threads send the post ID twice (replies and quotes). Requests may be billable. Each endpoint reads only the first page.
- **`twitterApiIoKey`** (`twitterapi.io`) or **`socialDataApiKey`** (`socialdata.tools`) — X Latest, Replies, Quote Tweets & User Timelines
- **`tikhubApiKey`** (`tikhub.io`) — Xiaohongshu notes + top comments, Weibo search + Weibo Hot Search board
- **`githubToken`** (`github.com/settings/tokens`, free) — raises GitHub rate limit from 60 → 5,000 req/hr
- **`feishuWebhook` / `wecomWebhook` / `dingtalkWebhook` / `telegramBotToken` + `telegramChatId` / `discordWebhook` / `slackWebhook`** — 7×24 Watch Clock push delivery

### Hosted Cloud Service (`gateway/server.mjs` + `gateway/accounts.mjs` + `gateway/payments.mjs`)

```bash
npm run gateway   # self-hostable hardened gateway (LRU cache + per-IP rate limit + Dockerfile + accounts/credits + Stripe Checkout)
```

| Endpoint | Cost | What it does |
|---|---|---|
| `POST /api/signup` `{ email, name? }` | free | Issues a `wind_live_…` API key (only its SHA-256 hash is stored) + **free credits** (`WIND_FREE_CREDITS`, default 200) |
| `GET /api/sweep?q=…` | `credits.sweep` (1) | Federated sweep. **Cache hits are free** |
| `GET /api/whois?target=…` | `credits.whois` (2) | Identity probe **including the 风评 reputation block** |
| `GET /api/rep?target=…` | `credits.rep` (2) | Public Reputation (风评) report |
| `GET /api/me` | free | Profile, credit balance, recent usage ledger |
| `POST /api/redeem` `{ code }` | free | Redeem a manual top-up code (`WIND_REDEEM_CODES="CODE:CREDITS,…"`) |
| `POST /api/checkout` `{ pack_id }` | free | Create a **Stripe Checkout** session for a credit pack → `{ checkout_url, session_id }` (needs `WIND_STRIPE_SECRET_KEY`; packs: starter 1,000cr / $9, pro 6,000cr / $49, max 30,000cr / $199, overridable via `WIND_CREDIT_PACKS`) |
| `POST /api/topup` | webhook | **Stripe** `checkout.session.completed` with `stripe-signature` verification (`WIND_STRIPE_WEBHOOK_SECRET`), or generic provider callback (LemonSqueezy / 爱发电 / WeChat Pay) with HMAC-SHA256 `X-Wind-Signature` — idempotent on `external_id` |
| `GET /api/pricing` | free | Free credits, per-endpoint costs, credit packs, `checkout_enabled`, top-up URL |

- **Payments in 3 env vars:** `WIND_STRIPE_SECRET_KEY`, `WIND_STRIPE_WEBHOOK_SECRET`, and point a Stripe webhook at `POST /api/topup` (`checkout.session.completed`). Credits land in the buyer's account the moment Stripe confirms payment; replays are idempotent.
- Responses carry `X-Wind-Credits-Remaining` / `X-Wind-Credits-Charged`; exhausted accounts get **HTTP 402** with `{ code: "insufficient_credits", topup_url }`.
- Set `WIND_REQUIRE_ACCOUNT=1` to close the gateway to anonymous callers; `WIND_GATEWAY_KEYS` static keys still work for the operator with unlimited credits.
- **Bring-your-own-key (BYOK) stays free forever** — the CLI and skill run locally with the user's own keys; the hosted gateway is the paid convenience layer.

---

## Testing & Contributing

```bash
npm test
npm run examples
```

See [CONTRIBUTING.md](./CONTRIBUTING.md). Licensed under [Apache-2.0](./LICENSE).
