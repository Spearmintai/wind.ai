# Playbook: Multi-Year Controversy & Rashomon Chronicle (编年史罗生门)

Use this workflow for multi-party public controversies, entertainment drama, or "he-said-she-said" disputes where emotions run hot and facts are buried under fan wars.

## Iron Rules
1. **Chronicle First (编年史绝对主干):** Trace the dispute strictly from Day 0 to Today (`timeline[]`), marking every inflection point with exact dates and primary sources.
2. **Separate 3 Layers Explicitly:**
   - **Verified Facts (事实像):** Publicly aired footage, official studio/police statements, verifiable dates & numbers.
   - **Party Statements (当事人陈述):** Clearly attributed ("Party A stated…", "Party B countered…").
   - **Public / Fan Sentiment (风向/媒体向):** Memes, opinion reversals, and polarization read from comments.
3. **Audit the Proof Gap:** Explicitly test whether hard proof (recordings, chat logs, third-party witnesses) exists or whether the core accusation rests on hearsay/guesswork—and put unverified claims in `open_unknowns[]`.

## Commands
```bash
wind sweep "<party A> <party B> 时间线 实锤" --deep
wind sweep "<party A> <party B> 声明 最新" --sources web,xhs
wind compile <dossier.json> --strict --open
```
