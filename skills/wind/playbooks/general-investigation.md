# Playbook: Anything That Needs Search / Investigation (通用高配调研)

Use this playbook as the **default entry point** whenever the user asks any question that requires live search or investigation — not just breaking news. Examples: "how did X go viral?", "what do people actually think of this company / founder / product?", "is this tool worth switching to?", "who is winning in <market> right now?", "why did <repo> blow up?", "what happened with <event>?", "compare A vs B on real-world reception", "give me the timeline and receipts".

**Why Wind beats a bare Google / Exa / RAG lookup:** it doesn't stop at SEO pages. It sweeps primary sources *and the argument around them* — HN comments, GitHub issues/commits, ArXiv/OpenReview, Reddit, 知乎/百度/必应, 微信公众号 — then locks every claim to a receipt and separates **Facts (事实像)** from **Narrative / Sentiment (风向/媒体向)**.

## Step 0 — Classify the question (10 seconds)

| Question shape | Add these commands |
|---|---|
| "How/why did X become popular?" (growth forensics) | `wind timeline "<X>" --since 180d --buckets 12 --pretty` (native time slices + scenes), `wind sweep "<X>" --deep --since 180d`, `wind whois "<X>"`, `wind rep "<X>"`, `wind ledger search "<X>"`, `wind diff <key-url>` on launch pages |
| "What do people think of X?" (person / company / product) | `wind rep "<X>"`, `wind whois "<X>"` (embeds reputation) |
| "A vs B" (tool / repo / model / company) | `wind sweep "<A> vs <B>" --deep`, `wind palette <A> <B> --deep` (code), `wind rep "<A>"`, `wind rep "<B>"` |
| "Is this claim true?" | `wind sweep "<claim>" --deep`, `wind thread <top-url>`, `wind read <primary-url>` |
| "Catch me up on <topic>" | `wind catchup "<topic>" --since 90d --pretty` |
| "Who is this person?" | `wind whois "<name>"` + `wind sweep "<name>" --deep` |

## Step 1 — One-shot research (or deep sweep)

```bash
wind research "<question keywords, not a sentence>" --pretty   # sweep + pulse + 风评 + identity + native timeline
wind sweep "<question keywords, not a sentence>" --deep --since 90d --pretty
```

- Read `sentiment_pulse` **first** — it tells you the room mood (fear/despair, skepticism, anger, polarization) before you read a single headline.
- Note the **source mix**: if results are all web/SEO and zero HN/GitHub/Reddit, the query is too generic — re-run with the entity name, a product handle, or the exact phrase people use.
- For "how did it get popular", widen `--since` (180d / 1y) and run the **native timeline** (`wind timeline "<X>" --since 180d`): each window is a time-truncated query and reconstructs the scene of that moment (mood then, top voices, quotes). Read `anchors.day0` for the first primary post, `anchors.peak` and `inflections` for the inflection point (HN front page, a KOL tweet, a 公众号 piece, a Product Hunt launch).

## Step 1.5 — Native time-series timeline (default; never hand-sort dates)

```bash
wind timeline "<X>" --since 30d --pretty                       # default slices: 7d→daily, 30d→10 windows, 90d→12 windows
wind timeline "<X>" --since 180d --buckets 12 --beats --save   # ready Chronicle beats + timeline.json
```

- Time truncation is native: HN `created_at_i` range, GitHub `created:<start>..<end>`, X `since:/until:`, ArXiv `submittedDate:[…]`; Reddit/web/公众号/小红书 are bucketed by `published_at`.
- Each window = one **scene**: `mood.dominant_mood` / `label_zh` / `controversy_index`, `top_voices`, `top_signals`, `quotes`, `receipts`, `engagement`, `scene_summary_zh`.
- Use `windows[]` as the Chronicle backbone: beat `time` = window start, `event` = lead signals, `note` = `scene_summary_zh`, plus `mood_label`, `controversy_index`, `quote`, `voices`, `url`, `receipts`. Pass the saved timeline to `wind compile --strict --timeline <timeline.json>`.

## Step 2 — Go primary (the receipts)

```bash
wind thread <hn-id-or-url> --limit 25     # comment tree + pushback
wind read <url>                            # full article / doc / pricing page
wind diff <url-or-owner/repo>              # snapshot now → catches stealth edits later
wind whois "<person-or-project>"           # GitHub + academic + HN + reputation in one call
wind rep "<name>"                          # verdict badge, score, platform breakdown, quotes
```

## Step 3 — Growth forensics (for "why did X blow up?")

1. **Timeline (native)**: run `wind timeline "<X>" --since 180d`; read `anchors.day0` → `anchors.peak` → `inflections` → `windows[].mood` (how the room's mood shifted window by window).
2. **Amplifiers**: which platforms carried it in each window (HN points, GitHub stars velocity, 公众号 reposts, X engagement) — see `windows[].top_voices` and `source_counts`.
3. **Trigger**: was it a launch, a controversy, a benchmark, a meme, or a person? Compare the window *before* the peak with the peak window's `scene_summary_zh`.
4. **Reality check**: does the primary artifact (repo, paper, product) match the hype? Use `wind diff` / `wind palette` / `wind read`.
5. **Counter-signal**: what does the pushback in `wind thread` say — and which window's `quotes[]` captured it first?

## Step 4 — Compile the Dual Payload (mandatory)

1. `timeline[]` from the native timeline windows (oldest → newest) — Day 0 → Amplification → Peak → Latest turn. Keep each beat's scene fields (`mood_label`, `controversy_index`, `quote`, `voices`, `url`, `receipts`) so the dossier renders "what it felt like then", not just a date-sorted list.
2. `tldr_facts` = stripped verified facts; `tldr_narrative` = media framing + real room mood.
3. Every sharp claim anchored to a receipt URL. Unproven → `open_unknowns[]`.
4. ```bash
   wind compile <dossier.json> --strict --timeline <timeline.json> --open
   ```

## Step 5 — Terminal reply

Lead with the verdict + mood, then 3–6 dated Chronicle bullets, then the 2–4 receipts that matter, then what's still unknown. Keep chat crisp; the dossier carries the detail.

## Missing-key note

If `sources_unconfigured` lists `x`, `xhs`, or `weibo`, say which key unlocks it (`wind config set twitterApiIoKey …`, `wind config set tikhubApiKey …`). 微信公众号 needs **no key** (zero-key search + direct article fetch + optional RSS feeds).
