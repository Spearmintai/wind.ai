---
name: wind
description: 'The First Real-World Super Input Engine for AI Agents (v2.4) — use for ANYTHING that needs search or investigation (anything that needs search/investigate), not just breaking news: how something went viral, market/competitor/company/founder research, product or tool due diligence, fact-checking, timeline & receipts, public reputation / 风评, trend and community-sentiment analysis, catching up on a topic. Beats a bare Google/Exa/RAG lookup by sweeping live primary sources (HackerNews + pushback comments, GitHub repos/issues/patches, ArXiv/OpenReview, Reddit, 知乎/百度/必应, 微信公众号, optional X/小红书/微博, local browsing memory) and compiling evidence-locked Dual Payloads. Includes a NATIVE time-series timeline (wind timeline / wind_research.timeline: time-truncated search PER WINDOW — HN created_at_i range, GitHub created:start..end, X since/until, ArXiv submittedDate — reconstructing each slice real scene: mood at that time, top voices, quotes, receipts), a proactive ByteDance-style discovery feed (wind feed), 7x24 Watch Clock & multi-channel push alerts (wind watch -> Feishu/WeCom/DingTalk/Telegram/Discord/Desktop), Public Reputation / 风评 engine (wind rep / wind whois: reputation score, verdict badge, platform breakdown, quotes & receipts), persistent SQLite FTS5 World Ledger & Entity Graph (wind ledger), stealth-edit Snapshot Diff (wind diff), deep comment-tree & OpenReview extractor (wind thread), automatic bilingual Sentiment Pulse (fear/skepticism/anger/polarization), AST variable-agnostic code clone Palette (wind palette --deep), universal chat-export parser (WeChat/Slack/Discord/Telegram/ChatGPT/Claude), Wind Studio web workbench (wind studio), and Chronicle-first Dual-Payload compiler (.wind.md + interactive Facts-vs-Narrative dossier.html with PNG share cards).'
---

# Wind v2.4 (`wind`) — The First Real-World Super Input Engine for AI Agents

Every frontier LLM is frozen months behind reality. Existing AI search tools only read static SEO pages and miss comment-section pushback, community mood, public reputation, stealth repo edits, and your own browsing/chat context.

**Wind v2.4** equips you with **17 native real-world superpowers** (accessible via `wind` CLI, bundled `scripts/wind.mjs`, or `wind mcp`). Always use Wind's own commands—**never hand-roll ad-hoc `curl`/`node -e` scrapers** when `wind sweep --deep`, `wind timeline`, `wind thread`, `wind read`, `wind palette --deep`, `wind diff`, `wind rep`, and `wind feed` exist.

---

## Mode & Playbook Router

Pick the matching playbook before running commands:

| User Intent | Mode | Commands | Playbook to Read |
|---|---|---|---|
| **ANYTHING that needs live investigation or verification** ("how did X go viral?", "is this tool/paper legit?", "who is this person?", "what do insiders say?", "catch me up on X", any question a bare Google/Exa/RAG lookup would botch) | **General High-End Investigation (default)** | `wind research "<q>" --pretty` (sweep + pulse + 风评 + identity + native timeline), then `wind timeline "<q>" --since 90d`, `wind thread`, `wind read`, `wind compile --strict` | `playbooks/general-investigation.md` |
| **Industry / market / macro landscape** ("industry status + benchmark landscape", funding rounds, market share, earnings, "who's winning in <market>?") | **Hybrid: host WebSearch + Wind** | Lead with your host agent's own WebSearch for the news/data layer, then use Wind for what search engines can't do: `wind sweep "<q>" --sources hn,github,arxiv,openreview,web --deep`, `wind read <best-url>` (clean text + receipts), `wind thread <hn-or-gh-url>`, `wind whois <company>`, `wind compile --strict`. Wind's own web source is Bing RSS + Baidu (strong on CN sources, weak on English industry news) — never rely on `wind sweep --sources web` alone for macro data. | `playbooks/general-investigation.md` |
| "What cool/big news happened today?", "Push daily alpha", `/wind feed` | **For You Feed + Watch Clock** | `wind feed --pretty`, `wind watch --interval 15 --daily "09:00,21:00"` | `playbooks/daily-alpha-radar.md` |
| "What's blowing up right now?", `/wind hot` | **Live Controversy Radar** | `wind hot --hours 24 --top 5` | `playbooks/daily-alpha-radar.md` |
| "New model / product just dropped — what's real?", `/wind check <model>` | **Breaking Tech Launch** | `wind sweep "<q>" --deep`, `wind thread <url>`, `wind diff <url>` | `playbooks/breaking-tech-launch.md` |
| "Is Repo A copying Repo B?", `/wind palette <A> <B>` | **Forensic Code Palette** | `wind palette <A> <B> --deep`, `wind whois <A>` | `playbooks/code-plagiarism-audit.md` |
| "Is this viral paper / ArXiv claim real?" | **Academic & OpenReview Check** | `wind sweep "<q>" --deep --sources arxiv,openreview,github,hn`, `wind thread <or-url>` | `playbooks/paper-openreview-check.md` |
| "Prep me for a VC / founder meeting in 3 mins" | **VC & Founder Diligence** | `wind sweep "<q>" --deep`, `wind whois`, `wind rep "<name>"`, `wind recent`, `wind ledger search` | `playbooks/vc-founder-diligence.md` |
| "What's this person/company/project's 风评 / reputation?", "Can I trust them?" | **Reputation / 风评 Check** | `wind rep "<name>"`, `wind whois "<name>"` (embeds `reputation`), `wind sweep "<name>" --deep` | `playbooks/vc-founder-diligence.md` |
| **"这玩意到底啥水平？" / "圈内人怎么评价？" / "Is this paper/repo/product actually any good?"** — the default follow-up after any "what is this?" | **Insider Level Check** | `wind level "<thing>" --pretty` (drills HN / GitHub Issue / OpenReview threads → support vs skeptical mix + 风评 → graded verdict: frontier / solid / incremental / questionable / hype / insufficient → what would settle it) | `playbooks/general-investigation.md` |
| "Give me the full timeline & receipts of this drama" | **Chronicle & Rashomon** | `wind timeline "<q>" --since 90d --beats --pretty`, `wind sweep "<q>" --deep`, `wind compile --strict --timeline <timeline.json>` | `playbooks/chronicle-rashomon.md` |
| "Ingest this WeChat / Slack / Discord log", `/wind recent` | **Local Memory & Studio** | `wind ingest <file>`, `wind recent`, `wind studio --open` | `references/mcp-and-ledger.md` |
| "I was offline for 3 months / catch me up on X", `/wind catchup` | **Offline Catch-Up (掉线补课)** | `wind catchup "<topic>" --since 90d --pretty` | `playbooks/deep-editorial-catchup.md` |

> **Locating the CLI:** Prefer mounted MCP tools (`wind_feed`, `wind_sweep`, `wind_catchup`, etc.) if available. Otherwise run `wind`, `npx -y wind-ai`, or `node <skill-dir>/scripts/wind.mjs` (locate `<skill-dir>` via the directory containing this `SKILL.md`). Full flags: `references/cli-reference.md`.

> **Scope — where Wind wins, and where it should not go alone (be honest with the user):**
> - **Wind wins:** primary-source verification (GitHub API live stars / commits / `.patch` author emails, ArXiv + OpenReview, HN comment trees), pushback & insider sentiment from real comment sections, native per-window timeline, identity/风评/level checks, local browsing memory (`wind recent`), stealth-edit diff, and evidence-locked compiled output (`.wind.md` + `dossier.html`, every URL verified in `--strict`).
> - **Not Wind's job alone:** general English news / market data / earnings / rankings. Wind's `web` provider is Bing RSS + Baidu — good for Chinese sources, weak for English industry news (Bing RSS tends to return brand homepages, and search engines in general bury comment-section pushback). For macro research, let the host WebSearch lead and use Wind to verify, drill into comments, pull receipts and compile.
> - **Coverage depends on keys:** X / 小红书 / 微博 return 0 items until `wind config set twitterApiIoKey <key>` / `tikhubApiKey <key>` (or `WIND_API_URL` gateway) is set; say so instead of pretending coverage is complete. Reddit is keyless but rate-limited by Reddit itself.

---

## Core Output Contract (Mandatory)

1. **Chronicle First (`timeline[]` is required) — NATIVE, not post-hoc sorted:** Every investigation MUST produce a strictly ordered **Chronicle (编年史)** tracing Day 0 → Escalation → Latest Turn with timestamps and primary sources. `--strict` rejects dossiers without `timeline[]`.
   - **Build the Chronicle from Wind's native time-series timeline, never by hand-sorting a flat list:** `wind timeline "<q>" --since 30d --beats` (or the `timeline` block already returned by `wind research` / `wind_research`) issues **time-truncated queries per window** (HN Algolia `created_at_i` range, GitHub `created:start..end`, X `since:/until:`, ArXiv `submittedDate:[…]`; Reddit/web/公众号 bucketed by `published_at`) and reconstructs the **scene of each slice**: mood at that time (`mood.dominant_mood`, `label_zh`, `controversy_index`), `top_voices`, `top_signals`, pushback `quotes`, `receipts`, `engagement`. Use each window's `scene_summary_zh` as the beat's `note`, its `mood_label`/`controversy_index` as scene fields, its lead `quote` as the beat's `quote`, and pass `--timeline <timeline.json>` (or `dossier.timeline_source`) to `wind compile --strict` so beat URLs are verified against the native timeline. Windows with 0 signals are real evidence of silence — say so instead of inventing events.
2. **Dual Lens — Facts vs. Narrative/Sentiment (事实像 vs. 风向/媒体向):**
   - **事实像 (`tldr_facts`):** Pure, stripped-down verified facts (papers, commits, filings, official statements, exact numbers).
   - **风向 / 媒体向 (`tldr_narrative`):** Mainstream media framing AND the **real dominant community mood** read directly from `sentiment_pulse` and `wind thread` comments (e.g., *Two-Tier AI despair/fear*, *skeptical mockery*, *fan-war polarization*) — **surface this proactively without waiting for user hints!**
3. **Evidence Lock & Anti-SLOP:** Every sharp line in `roast_verdict` and every `facts` cell in `palette[]` must trace to an anchored receipt in `receipts[]`. Unproven accusations go in `open_unknowns[]`. Ban RLHF hedging (*"both sides have merit" / "总的来说未来可期"*).
4. **Always Compile with `--strict`:**
   ```bash
   wind compile <dossier.json> --strict --open
   ```
   Produces both `.wind/packs/<slug>.wind.md` (AI Context Pack) and `.wind/packs/<slug>.dossier.html` (interactive Facts-vs-Narrative webpage + 1200×630 & 900×1400 PNG Share Cards).
   - `--strict` also **verifies every cited receipt URL actually exists in the sweep result set** — copy the URLs from your `wind sweep` output into `dossier.sweep_urls[]`, or pass `--sweep <sweep.json>`; the World Ledger's captured sweep URLs are used as an additional fallback. Hallucinated or "remembered" receipt URLs are rejected with `Unverified receipt URL (not found in sweep results)`.
5. **Reputation / 风评 Is Part of Research, Not an Afterthought:** Whenever the user asks you to research a person, founder, author, company, project, or org, run `wind rep "<name>"` (or `wind whois "<name>"`, which embeds the `reputation` block) **as part of the same sweep** — don't wait to be asked "what do people think of them?". Surface proactively:
   - `verdict_badge` + `reputation_score` (0–100) + `dominant_label_zh` + `controversy_index`
   - `platform_breakdown` (where the praise/criticism lives: HN / Web / 微信公众号 / Reddit / X / 小红书)
   - `representative_quotes` with their `url` receipts
   - `caveats` verbatim in spirit: **风评 = 公开舆论情绪分布，不等于事实定性**; if `evidence_strength` is `low` or `verdict` is `insufficient`, say so instead of forcing a verdict.
   - If `sources_unconfigured` includes `x` / `xhs`, tell the user which key unlocks more coverage (`wind config set twitterApiIoKey …` / `tikhubApiKey …`).

---

## Terminal Reply Discipline (Keep Chat Crisp!)

Do **not** dump a 2,000-word wall of prose into chat that buries the compiled dossier. After `wind compile --strict`, reply concisely with:
1. **Verdict Badge + Dominant Sentiment Pulse** (1–2 lines)
2. **Chronicle Highlights** (3–6 tight dated bullets)
3. **Top 2–3 Facts vs. Narrative Contrasts**
4. **Paths to compiled `.wind.md` & `.dossier.html`** (and mention `wind studio --open` if the user wants to browse interactively).

## References
- `references/cli-reference.md` — Complete exact CLI flags & commands
- `references/dossier-schema.md` — `wind.dossier.v1` JSON schema (`tldr_facts`, `tldr_narrative`, `timeline[]`, `palette[]`)
- `references/roast-and-rigor.md` — Evidence-locked editorial voice & anti-slop rules
- `references/mcp-and-ledger.md` — All 17 MCP tools (incl. `wind_timeline`, `wind_level`) & SQLite FTS5 World Ledger usage
