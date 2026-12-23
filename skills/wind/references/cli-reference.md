# Wind v2.2 — Complete CLI Reference

Quick exact command/flag reference for agents (so you never guess flags).

## Discovery & Proactive Push
- `wind hot [--hours 24] [--top 5] [--pretty]`
- `wind feed [--hours 24] [--limit 12] [--topics "a,b"] [--no-learn] [--save-brief] [--pretty]`
- `wind feed like|mute|remove <topic> [--weight 2.0]`
- `wind feed profile`
- `wind watch [--interval 15] [--daily "09:00,21:00"] [--desktop] [--once] [--force-brief] [--dry-run] [--hours 24]`

## Deep Investigation & Forensics
- `wind sweep <query> [--deep] [--sources hn,github,arxiv,openreview,reddit,local,x,xhs,wechat,web] [--since 72h] [--limit 8] [--save] [--pretty]`
- `wind thread <url-or-hn-id> [--limit 20] [--pretty]`
- `wind read <url>` — supports WeChat Official Accounts (`mp.weixin.qq.com`) with clean title/account/date/body extraction
- `wind catchup <topic> [--since 90d] [--limit 6] [--out-dir <dir>] [--pretty]`
- `wind palette <targetA> [targetB] [--deep]`
- `wind diff <url-or-owner/repo>`
- `wind ledger [search <q> | graph | stats] [--limit 25] [--source hn]`
- `wind whois <handle-or-repo-or-name> [--no-rep]` — GitHub + Academic + HN + embedded `reputation` (风评) block
- `wind rep <name-or-handle-or-org> [--limit 8]` — Public Reputation (风评): `reputation_score` 0–100, `verdict` (`positive|mixed|polarized|negative|neutral|insufficient`), `verdict_badge`, `dominant_label_zh`, `controversy_index`, `evidence_strength`, `platform_breakdown`, `representative_quotes`, `receipts`, `caveats`, `summary_zh/en`. Sources: HN, Web (CN+EN), 微信公众号, Reddit (+ X / 小红书 / 微博 when keys configured).

## Feeds & Local Memory
- `wind feeds [list | add <name> <rss-url> [tags] | remove <name> | fetch <name-or-url>]`
- `wind recent [--query <q>] [--hours 72] [--limit 25] [--pretty]`
- `wind ingest <file-or-url> [--source wechat|slack|discord|telegram|chat] [--title <title>]`

## Compile & Agent Integration
- `wind compile <dossier.json|-> [--strict] [--out-dir <dir>] [--global] [--open]`
- `wind render <dossier.json> [--out <file.html>] [--md] [--open]`
- `wind packs [list | show <slug>] [--global]`
- `wind studio [--port 3399] [--open]`
- `wind mcp`
- `wind doctor`
- `wind config [set <key> <value>]`
