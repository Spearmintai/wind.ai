# Playbook: Offline Catch-Up & Deep Editorial Synthesis (掉线补课 + 深度特稿)

Use this workflow when the user has been offline for weeks/months, or wants a comprehensive "everything that changed" essay in the style of `elsewhere / 甲子光年 / 赛博禅心 / 卡兹克`.

## Step 1 — Run `wind catchup` (World Delta Pack)
```bash
wind catchup "<domain or topic>" --since 90d --pretty
```
This slices the window into chronological periods, pulls high-signal HN milestones, GitHub star-surge repos, ArXiv/OpenReview, Bing/Baidu/Zhihu, WeChat Official Accounts & subscribed RSS feeds, clusters Cross-Source Resonance, and writes `~/.wind/catchups/<slug>-catchup.wind.md`.

## Step 2 — Drill Into the Top Milestones
For the top 2–3 events in `top_milestones`:
```bash
wind sweep "<milestone title>" --deep --pretty
wind thread <hn-id-or-url> --limit 25
wind read <wechat-mp-or-article-url>
```
- Read `sentiment_pulse` to capture the true room mood.
- Pull 1–2 long-form WeChat Official Account or blog articles for nuance (`wind read https://mp.weixin.qq.com/s/...`).

## Step 3 — Write the Deep Synthesis (When Asked for a Full Article)
- **Chronicle backbone:** chronological windows → inflection points → present state.
- **Tension /思潮 thread:** what the mainstream believed at the start vs. what the receipts proved by the end.
- **Zero AI slop:** concrete numbers, dates, quotes, and primary URLs; no generic filler.
- **Mountable AI Pack:** save the final `.wind.md` with `wind compile --strict` or keep `catchup.wind.md` in `~/.wind/catchups/` so the agent retains full context in future sessions.
