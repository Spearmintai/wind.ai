# Playbook: ByteDance-Style Daily Alpha Radar & 7×24 Watch Clock

Use this workflow when the user wants Wind to **proactively feed them breaking tech/AI/market news every day** without manually typing queries.

## Step 1 — Run Personalized "For You" Feed
```bash
wind feed --pretty --save-brief
```
- Learns passive interests from recent local Chrome/Edge browsing titles (`~/.wind/interests.json`).
- Detects **Cross-Source Resonance** (topics simultaneously surging across 2+ platforms: HN + GitHub + Zhihu + Weibo/X).
- Applies ByteDance-style Explore/Exploit diversity re-ranking.

## Step 2 — Train Interests in 1 Second
```bash
wind feed like "world models"
wind feed like "openai"
wind feed mute "crypto"
wind feed profile
```

## Step 3 — Turn on the 7×24 Watch Clock (挂钟推送)
Configure any push channel once (`feishuWebhook`, `wecomWebhook`, `dingtalkWebhook`, `telegramBotToken` + `telegramChatId`, `discordWebhook`, `slackWebhook`):
```bash
wind config set feishuWebhook "https://open.feishu.cn/open-apis/bot/v2/hook/..."
wind watch --interval 15 --daily "09:00,21:00" --desktop
```
Or launch the interactive visual workbench:
```bash
wind studio --open
```
