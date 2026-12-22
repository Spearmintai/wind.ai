---
name: wind
description: 'Give your AI the same live internet speed as you: federated real-time sweep across HackerNews (stories + pushback comments), GitHub (repos, issues, commit .patch emails), ArXiv/Semantic Scholar, Reddit, local Chrome browsing history, passive tab feed, and optional X/Xiaohongshu/WeChat streams — compiling Dual Payloads: an ultra-dense AI Context Pack (.wind.md) and a shareable Dream-vs-Reality Hammer Dossier (dossier.html) with side-by-side Palette (调色盘) and evidence-locked Savage Roast Verdict. Use when the user asks to check a viral rumor/drama ("/wind check"), compare a hyped repo or paper against prior art ("/wind palette"), dig up identity/receipts on a founder/author ("/wind whois"), catch up on what they just browsed ("/wind recent"), or mount live real-world context beyond the model knowledge cutoff.'
---

# Wind (`wind`) — Same Live Internet Speed as You

Every LLM is frozen at its knowledge cutoff. The highest-alpha reality — the last 72 hours to 6 months of viral launches, academic scoops, open-source copycat drama, VC rumors, and comment-section pushback — lives outside static SEO web pages.

Your job when this skill fires is to **bridge that cutoff gap in 15–30 seconds** using the `wind` CLI, separate **Facts (事实像 — what strictly happened, in chronological order)** from **Narrative / Public Sentiment (风向/媒体向 — how the mainstream crowd, media, and communities actually feel & react)**, and compile **Dual Payloads**:
1. **Payload A — AI Context Pack (`.wind/packs/<slug>.wind.md`)**: Ultra-dense, zero-fluff machine context written for *your own downstream reasoning* — always led by a **Verified Chronicle (编年史时间线)**, Factual Ground Truth vs. Public Sentiment, Contradiction Palette, Hard Receipts, and Open Unknowns.
2. **Payload B — Human Shareable Dossier (`.wind/packs/<slug>.dossier.html`)**: A single-file, dark-editorial interactive webpage with a **Facts vs. Narrative/Sentiment Toggle (事实像 / 风向·媒体向 / 双镜对照)**, **Chronicle Timeline (编年史主干)**, **Side-by-side Palette (调色盘)**, **Whois Entity Cards**, and an evidence-locked **Verdict (一针见血判词)**.

---

## Core Output Contract (Mandatory)

1. **Chronicle First (编年史是必选项):** Every Wind investigation MUST output a strictly ordered **Chronicle (`timeline[]`)** tracing how the event started, escalated, and turned — never an unstructured blob of prose. `--strict` rejects dossiers without `timeline[]`.
2. **Two Lenses — Facts vs. Narrative/Sentiment (事实像 vs. 风向/媒体向):**
   - **事实像 (`tldr_facts` / right column):** Pure, stripped-down chronology of what actually happened, backed by primary artifacts (papers, commits, filings, verbatim quotes, recordings/statements).
   - **风向 / 媒体向 (`tldr_narrative` / left column):** How the mainstream public, tech/industry community, and media are *reacting emotionally and framing it right now* — **you MUST proactively read the room from comments/HN/Zhihu/Weibo** (e.g., if people are terrified, depressed, furious, or split into two camps, surface that exact dominant emotion without waiting for the user to hint at it!).
3. **CLI Self-Containment Check:** Try `wind`, then `npx -y wind-ai`, or `node <skill-dir>/scripts/wind.mjs` / `node <repo>/bin/wind.mjs`.

---

## Mode Router

Match the user's intent to one of four modes:

| User intent | Mode | Primary CLI commands |
|---|---|---|
| "What's hot right now?", "Find fresh drama", `/wind hot` | **Hot Radar (实时热瓜雷达)** | `wind hot --hours 24 --top 5` → pick #1 and run Check |
| "What's going on with X?", "Fact-check this viral post/rumor", `/wind check <topic>` | **Check (一线鉴瓜)** | `wind sweep "<query>" --since 7d` + `wind recent --query "<query>"` |
| "Is repo/paper A copying B?", "Build a palette/调色盘", `/wind palette <A> [B]` | **Palette (调色盘对比)** | `wind palette <A> [B]` + `wind sweep "<A> plagiarism OR fork OR wrapper"` |
| "Who is this founder/author/handle?", `/wind whois <target>` | **Whois (公开履历核查)** | `wind whois <target>` + `wind sweep "<target>"` |
| "Catch up on what I just read / this chat log", `/wind recent` | **Recent (同频记忆)** | `wind recent --hours 24` (or `wind ingest <file>` first) |

> **Locating the CLI / MCP:** If the `wind` MCP server (`wind mcp`) is mounted, call `wind_hot`, `wind_sweep`, `wind_palette`, `wind_whois`, `wind_recent`, `wind_compile` directly. Otherwise invoke `wind` (from `npm i -g wind-ai` / `npm link`), `npx wind-ai`, or `node <repo>/bin/wind.mjs`.

---

## The 2-Hop Investigative Loop (Mandatory)

Never stop at a single surface-level search. Follow this exact loop:

### Hop 1 — Federated Sweep + Local Memory Anchor
1. Run `wind sweep "<core entity or phrase>" --limit 8` (returns JSON with HN stories + comments, GitHub repos + issues, ArXiv/Semantic Scholar papers, Reddit threads, local Chrome history + `~/.wind/recent.jsonl`, plus X/Xiaohongshu if configured).
2. If the user pasted a screenshot, URL, or chat log, ingest or extract exact entity names, handles, repo slugs, and ArXiv IDs first.
3. Pay special attention to `signal_breakdown.comment_pushback` and `hop2_seeds` (`github_repos`, `arxiv_ids`, `handles`). **A claim without checking comment pushback is half-blind.**

### Hop 2 — Follow the Receipts (Cross-Examination)
Pick the 1–3 highest-signal seeds from Hop 1 and run targeted follow-ups:
- **Code / Repo claim?** Run `wind palette <claimed-repo> <prior-art-repo>` or `wind whois <owner/repo>` to check real commit history, license, `.patch` author emails, and whether it's an unmodified fork/wrapper.
- **Academic / Paper hype?** Run `wind whois "<first author>"` and search prior art via `wind sweep "<method name> prior art OR similar"` to see if the "breakthrough" renames existing equations or only runs on toy datasets.
- **VC / Startup hype?** Contrast the founder's pitch/PR claim directly against GitHub activity, HN/Reddit/X comment pushback, and verifiable public numbers.

### Hop 3 — Compile Dual Payloads
Synthesize everything into a single `wind.dossier.v1` JSON document (schema in `references/dossier-schema.md`) and run:
```bash
wind compile <tmp-dossier.json> --strict --open
```
This writes both:
- `.wind/packs/<slug>.wind.md` (AI Context Pack — mountable in future turns via `wind packs show <slug>`)
- `.wind/packs/<slug>.dossier.html` (Human Shareable Hammer Dossier)

---

## Editorial Rules — Zero RLHF Slop

Read `references/roast-and-rigor.md` before writing `roast_verdict` and `palette` rows. The iron laws:

1. **Evidence Lock (No Defamation / No Invention):** Every sharp line in `roast_verdict` and every `reality` cell in `palette` MUST trace to a concrete receipt from Hop 1/Hop 2 (a quote, commit SHA, paper citation, date, or metric). If something is unverified, put it in `open_unknowns` — never fabricate a dunk.
2. **Zero Both-Sidesing:** Ban phrases like *"一方面…另一方面…让我们拭目以待"* / *"It remains to be seen"* / *"Both sides raise valid points"*. If the receipts show a 95% wrapper, call it a wrapper. If the receipts show the project is genuinely cracked and legit, set `verdict_tone: "legit"` and praise it cleanly!
3. **Contrast Is Comedy:** The funniest, most viral roast is simply placing the subject's grandest claim next to the cold hard number (e.g., *"Claims 1T-parameter AGI foundation model; admits in chat at 13:32 'I haven't used AI in a long time'"*).
4. **Match User Language:** Write the dossier and terminal summary in the user's language (Chinese if they asked in Chinese, English if English), preserving exact original technical terms and quotes.

---

## Terminal Delivery Format

After running `wind compile`, reply to the user concisely with:
1. **Verdict Badge + 1-sentence Roast Verdict**
2. **Top 3 Dream vs. Reality contrasts** (bulleted, ultra-crisp)
3. **Paths to both compiled artifacts** (`.wind.md` AI Pack and `.dossier.html` Human Hammer Pack) and note any unconfigured sources (e.g. X / Xiaohongshu) only if relevant.
