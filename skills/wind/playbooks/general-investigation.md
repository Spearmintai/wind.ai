# Playbook: Anything That Needs Search / Investigation (通用高配调研)

Use this playbook as the **default entry point** whenever the user asks any question that requires live search or investigation — not just breaking news. Examples: "how did X go viral?", "what do people actually think of this company / founder / product?", "is this tool worth switching to?", "who is winning in <market> right now?", "why did <repo> blow up?", "what happened with <event>?", "compare A vs B on real-world reception", "give me the timeline and receipts".

**Why Wind beats a bare Google / Exa / RAG lookup:** it doesn't stop at SEO pages. It sweeps primary sources *and the argument around them* — HN comments, GitHub issues/commits, ArXiv/OpenReview, Reddit, 知乎/百度/必应, 微信公众号 — then locks every claim to a receipt and separates **Facts (事实像)** from **Narrative / Sentiment (风向/媒体向)**.

## Step 0 — Classify the question (10 seconds)

| Question shape | Add these commands |
|---|---|
| "How/why did X become popular?" (growth forensics) | `wind sweep "<X>" --deep --since 180d`, `wind whois "<X>"`, `wind rep "<X>"`, `wind ledger search "<X>"`, `wind diff <key-url>` on launch pages |
| "What do people think of X?" (person / company / product) | `wind rep "<X>"`, `wind whois "<X>"` (embeds reputation) |
| "A vs B" (tool / repo / model / company) | `wind sweep "<A> vs <B>" --deep`, `wind palette <A> <B> --deep` (code), `wind rep "<A>"`, `wind rep "<B>"` |
| "Is this claim true?" | `wind sweep "<claim>" --deep`, `wind thread <top-url>`, `wind read <primary-url>` |
| "Catch me up on <topic>" | `wind catchup "<topic>" --since 90d --pretty` |
| "Who is this person?" | `wind whois "<name>"` + `wind sweep "<name>" --deep` |

## Step 1 — Federated deep sweep (the wide net)

```bash
wind sweep "<question keywords, not a sentence>" --deep --since 90d --pretty
```

- Read `sentiment_pulse` **first** — it tells you the room mood (fear/despair, skepticism, anger, polarization) before you read a single headline.
- Note the **source mix**: if results are all web/SEO and zero HN/GitHub/Reddit, the query is too generic — re-run with the entity name, a product handle, or the exact phrase people use.
- For "how did it get popular", widen `--since` (180d / 1y) and look for the **first** primary post, then the inflection point (HN front page, a KOL tweet, a 公众号 piece, a Product Hunt launch).

## Step 2 — Go primary (the receipts)

```bash
wind thread <hn-id-or-url> --limit 25     # comment tree + pushback
wind read <url>                            # full article / doc / pricing page
wind diff <url-or-owner/repo>              # snapshot now → catches stealth edits later
wind whois "<person-or-project>"           # GitHub + academic + HN + reputation in one call
wind rep "<name>"                          # verdict badge, score, platform breakdown, quotes
```

## Step 3 — Growth forensics (for "why did X blow up?")

1. **Timeline**: list first-seen timestamps from sweep items; find Day 0.
2. **Amplifiers**: which platforms carried it (HN points, GitHub stars velocity, 公众号 reposts, X engagement)?
3. **Trigger**: was it a launch, a controversy, a benchmark, a meme, or a person?
4. **Reality check**: does the primary artifact (repo, paper, product) match the hype? Use `wind diff` / `wind palette` / `wind read`.
5. **Counter-signal**: what does the pushback in `wind thread` say?

## Step 4 — Compile the Dual Payload (mandatory)

1. `timeline[]` in strict UTC order — Day 0 → Amplification → Peak → Latest turn.
2. `tldr_facts` = stripped verified facts; `tldr_narrative` = media framing + real room mood.
3. Every sharp claim anchored to a receipt URL. Unproven → `open_unknowns[]`.
4. ```bash
   wind compile <dossier.json> --strict --open
   ```

## Step 5 — Terminal reply

Lead with the verdict + mood, then 3–6 dated Chronicle bullets, then the 2–4 receipts that matter, then what's still unknown. Keep chat crisp; the dossier carries the detail.

## Missing-key note

If `sources_unconfigured` lists `x`, `xhs`, or `weibo`, say which key unlocks it (`wind config set twitterApiIoKey …`, `wind config set tikhubApiKey …`). 微信公众号 needs **no key** (zero-key search + direct article fetch + optional RSS feeds).
