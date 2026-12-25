<p align="center">
  <img alt="Wind.ai — 全球首个面向 AI Agent 的现实世界超级输入引擎" src="./assets/wind-hero.svg" width="100%">
</p>

<h3 align="center">全球首个面向 AI Agent 的现实世界超级输入引擎 · Wind v2.4</h3>
<p align="center"><em>字节跳动式个性推荐情报流 · 7×24 挂钟自动推送 · 原生时间序列时间线（时间截断检索 + 逐窗还原当时场景）· 公开风评引擎（`wind rep`）· SQLite FTS5 持久化世界账本 · AST 代码鉴抄调色盘 · 评论树与 OpenReview 深抓 · 微信公众号全文与 RSS 订阅 · 90 天掉线补课 · 本地 Wind Studio 控制台 · 17 个原生 MCP 工具 · 云托管账号与额度网关。</em></p>

<p align="center">
  <a href="https://spearmintai.github.io/wind.ai/"><strong>在线主页</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#一键安装"><strong>一键安装</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#wind-v22-八大硬核子系统"><strong>八大子系统</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#字节式推荐流与-724-挂钟推送"><strong>推荐流与挂钟</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#公开风评引擎风评--wind-rep"><strong>风评引擎</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#16-个原生-mcp-工具"><strong>MCP 接入</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#云托管网关账号--额度"><strong>云托管与计费</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="./README.md"><strong>English</strong></a>
</p>

---

## 为什么是 Wind v2.4？

**你不需要再换一个 Agent，你的 Agent 缺的是接入现实世界的超级输入操作系统。**

**任何需要搜索或调研的事都可以交给 Wind**——不只是突发新闻：某人/某产品怎么火的？这家公司/创始人/项目的真实风评如何？这个工具或仓库值不值得换？这个市场现在谁在赢？这个人是谁？这篇论文的结论是真的吗？只要 Google / Exa / RAG 裸搜索会给你一堆 SEO 通稿和空口感觉，Wind 就是更好的默认引擎：直接扫实时一手信源**和围绕它的争论**，每条结论都锁定回执。

**大家实际拿它干什么：**

| 场景 | 命令 |
|---|---|
| **分析别人怎么火的** — 一份分析案例：9 天 ≈885 → 1.36 万 Star，按时间窗口逐段还原（[拆解锤包](./examples/compiled/hypit-growth-path.dossier.html) · [爆款基因](./examples/hypit-growth/hypit-growth-genes.md)） | `wind timeline "Hypit" --from 2026-09-01 --to 2026-12-24 --buckets 30` |
| **吃瓜查真伪** — 这条爆款宣称是真的吗？（[示例](./examples/compiled/junhan-sun-jepa-live-check.dossier.html)）· [**吃瓜名人堂：20 个历史名瓜**](./examples/compiled/hall-of-fame.html) | `wind sweep "<claim>" --deep` → `wind compile --strict` |
| **补齐网速** — 模型停在知识截止日？把过去 90 天压成一份「世界增量」上下文包 | `wind catchup "AI agents" --since 90d` |
| **查人 / 风评** — 身份溯源 + 公开风评口碑分，句句带收据 | `wind whois "<name>"` · `wind rep "<name>"` |
| **这玩意到底啥水平？圈内人怎么评价** — 深挖 HN / GitHub Issue / OpenReview 讨论串 → 看好 vs 质疑占比 + 风评 → 定级结论 + 还差什么才能定论 | `wind level "<thing>" --pretty` |
| **鉴抄** — 是 fork 还是原创？AST 变量无关的克隆检测（[示例](./examples/compiled/pearai-vs-continue-palette.dossier.html)） | `wind palette <A> <B> --deep` |
| **盯偷改** — 先快照后 diff，或者挂上开钟一有动静就推送 | `wind diff <url>` · `wind watch --interval 15` |
| **任意主题调研** — 一次跑完：扫描 + 情绪 + 风评 + 身份 + 原生时间线 | `wind research "<query>"` |

裸 Agent 与传统静态 AI 搜索（Exa / Perplexity）永远抓不到：
- **20 分钟前刚在 3 个平台同时引爆的突发大瓜**（你甚至还不知道该搜什么关键词！）
- **评论区里的真实情绪风向**（恐惧、绝望、群嘲、撕裂、OpenReview 审稿人差评）
- **一个人 / 创始人 / 项目在公开舆论里的真实风评**——带可点击实锤，而不是空口感觉
- **偷改 README / 删帖 / 改变量名套壳抄袭的底层代码实锤**
- **你刚刷过的 Chrome 标签页与微信/Slack/Discord 私域群聊记录**

**Wind v2.2** 零外部依赖、0 Key 开箱即用，一次性给 **Claude Code、Codex、Cursor、Gemini CLI 与 Claude Desktop** 装上 **8 大现实世界子系统**：

---

## Wind v2.2 八大硬核子系统

1. **⚡ 字节跳动式个性推荐流 + 7×24 挂钟自动推送（`wind feed` / `wind watch`）**
   - 自动从本机 Chrome/Edge 最近浏览标题学习兴趣权重，支持 `wind feed like/mute` 点赞/屏蔽实时训练；
   - 内置 **跨源共振检测（Cross-Source Resonance）**，同一事件同时在 2 个以上平台引爆直接顶置，并带 Explore/Exploit 多样性重排；
   - 支持 **飞书 / 企业微信 / 钉钉 / Telegram / Discord / Slack / 通用 Webhook + 本机系统桌面弹窗**，挂上 `wind watch --interval 15 --daily "09:00,21:00" --desktop` 就能第一时间吃瓜 + 每日定时播报。
2. **💬 深度评论树抓取 + 自动双语情绪风向引擎（`wind sweep --deep` / `wind thread` / `wind read`）**
   - 一键钻进 **HN 完整评论树、GitHub Issue/PR 讨论楼、OpenReview 盲审打分、X 回复与引战 Quote、小红书高赞评论楼**；
   - 自动计算 6 维情绪（恐惧绝望 / 质疑拆台 / 愤怒维权 / 群嘲玩梗 / 看好赞叹 / 舆论撕裂），**不等人提示就能主动读出全网真实情绪**。
3. **📚 持久化 SQLite FTS5 世界账本 & 实体共现图谱（`wind ledger`）**
   - 每次扫瓜、推荐流与群聊导入自动沉淀进 `~/.wind/ledger.sqlite`（FTS5 全文检索 + `@handle` / `repo` / `arXiv` 实体图谱），跨会话累计现实世界记忆。
4. **🕵️ 偷改与删库监控引擎（`wind diff`）**
   - 对任意 URL 或 GitHub 仓库做内容哈希快照与逐行 Diff，抓住公关偷改口径、删协议头或 force-push。
5. **🧬 AST 级变量无关代码鉴抄调色盘（`wind palette A B --deep`）**
   - 剥离注释与字面量、归一化用户标识符后比对控制流 k-gram 指纹——**即使把变量名全改了，也能通过高结构相似度 + 低原始词面相似度精准标出 Renamed Clone 实锤**。
6. **🖥️ 本地 Wind Studio 暗黑控制台（`wind studio --open`）**
   - 彭博终端风格本地 Web 工作台：For You 推荐流（支持点 👍/👎 实时训权重）、热瓜雷达、深度扫瓜与情绪脉冲、世界账本 FTS5 + Snapshot Diff、挂钟推送管理、锤锤包陈列馆。
7. **🕰 原生时间序列时间线（`wind timeline`）+ 编年史主干 + 事实像/风向双镜编译器（`wind compile --strict`）**
   - **时间截断检索**（类似搜索引擎的日期范围筛选，但逐窗口原生执行）：HN Algolia `created_at_i` 区间、GitHub `created:start..end`、X `since:/until:`、ArXiv `submittedDate:[…]`；Reddit / Web / 公众号 / 小红书按 `published_at` 归桶。
   - **编年史是原生还原的，不是后置排序**：每个时间窗口独立重建「当时的现场」——当时的风向/情绪、争议指数、头部声音、头部信号、反噬原话、回执与互动量；跨窗口给出锚点（Day 0 / 峰值 / 最新）与转折点（风向变化、量级突变）。`wind research` 默认自带 `timeline` 块；`wind timeline "<q>" --beats` 直接产出编年史节拍。
   - `--strict` 强制要求 **编年史时间线（`timeline[]`）** + **事实像 vs. 风向/媒体向** + 反端水校验 + **回执 URL 校验**（每条回执必须真实存在于 sweep 结果集：`dossier.sweep_urls`、`--sweep <sweep.json>` 或 World Ledger）+ **原生时间线校验**（`--timeline <timeline.json>`，节拍里的 URL 必须真实存在于该时间线），同步输出 `.wind.md` AI 状态包与离线 `dossier.html`（一键导出 1200×630 X 横卡 + 900×1400 微信/小红书竖版海报）。
   - `wind ingest` 原生解析 **微信合并转发/导出文本、Slack、Discord、Telegram、ChatGPT、Claude** 聊天记录。
8. **🧭 公开风评引擎 + 云托管账号额度网关（`wind rep` / `npm run gateway`）**
   - 调研任何人/项目时，直接给出 **公开风评**：口碑分 0–100、结论徽章（🟢 口碑良好 / 🟡 褒贬不一 / 🟠 争议巨大·两极分化 / 🔴 风评受损 / ⚪ 样本不足）、各平台情绪分布（HN / Web / 微信公众号 / Reddit / X / 小红书·微博）、代表性原话与可点击回执、证据强度与免责声明。
   - `wind whois` 已内嵌 `reputation` 风评块（`--no-rep` 可跳过）；MCP 新增 `wind_rep`。
   - 网关自带云托管账号层：`POST /api/signup` 发放 `wind_live_…` Key + 免费额度 → 每次调用按量扣额度（`X-Wind-Credits-Remaining`）→ 额度耗尽返回 **HTTP 402 + 充值链接**；支持兑换码与 HMAC 签名的支付回调。

---

## 公开风评引擎（风评 / `wind rep`）

```bash
wind rep "karpathy"
wind whois "Junhan Sun"          # whois 输出自动内嵌完整 reputation 风评块（--no-rep 可跳过）
```

返回 `wind.reputation.v1`：
- `reputation_score`（0–100）+ `verdict`（`positive` / `mixed` / `polarized` / `negative` / `neutral` / `insufficient`）+ `verdict_badge`
- `dominant_label_zh` / `controversy_index` / `evidence_strength`（`low` / `medium` / `high`）
- `platform_breakdown`：正面与负面评价分别来自哪里（Hacker News · Web/Bing/Baidu · 微信公众号 · Reddit · X · 小红书/微博）
- `representative_quotes`：最有代表性的好评与差评原话，每条带 `url`
- `receipts[]`、`caveats[]`、`summary_zh` / `summary_en`

**说人话的边界：** 风评是**公开信号的情绪分布，不等于事实定性**——每个结论都附可点击回执与免责声明；未配置 `twitterApiIoKey` / `tikhubApiKey` 时，X 与小红书/微博样本会缺失（列在 `sources_unconfigured`）；样本太少会返回 `insufficient`，不硬下结论。

---

## 字节式推荐流与 7×24 挂钟推送

```bash
# 1. 拉取今日“为你推荐”个性情报流（自动学习本地浏览记录 + 检测跨平台共振）
wind feed --pretty --save-brief

# 2. 1 秒训练你的兴趣画像
wind feed like "openai"
wind feed like "具身智能"
wind feed mute "crypto"

# 3. 配好飞书/企微/Telegram Webhook，开启 7×24 挂钟推送！
wind config set feishuWebhook "https://open.feishu.cn/open-apis/bot/v2/hook/..."
wind watch --interval 15 --daily "09:00,21:00" --desktop

# 4. 打开可视化本地工作台 Wind Studio
wind studio --open
```

---

## 一键安装

**0 外部 npm 依赖 · `skills/wind/scripts/` 已内置完整自包含运行时**（安装 Skill 即可直接跑，无需额外配置）。

```bash
# Claude Code / Codex / Cursor（通用 Agent Skills 标准）
npx skills add Spearmintai/wind.ai -g

# Claude Code Plugin Marketplace
claude plugin marketplace add Spearmintai/wind.ai
claude plugin install wind@wind-skills

# Gemini CLI 扩展
gemini extensions install https://github.com/Spearmintai/wind.ai

# 本地源码安装全局 CLI
git clone https://github.com/Spearmintai/wind.ai.git && cd wind.ai && npm link
wind doctor
```

---

## 17 个原生 MCP 工具

通过 `wind mcp` 暴露 `wind_research`（⭐ 任何调研的默认首选：深扫 + 情绪脉冲 + 风评 + 身份 + 原生时间线）、`wind_timeline`（逐窗时间截断检索 + 现场还原）、`wind_hot`、`wind_feed`、`wind_sweep`、`wind_thread`、`wind_read`、`wind_palette`、`wind_diff`、`wind_ledger`、`wind_whois`、`wind_rep`、`wind_level`（圈内人怎么评价 / 这玩意到底啥水平：深挖讨论串 + 看好/质疑占比 + 风评 → 定级结论 + 还差什么才能定论）、`wind_recent`、`wind_watch_once`、`wind_catchup`、`wind_compile`：

```json
{
  "mcpServers": {
    "wind": {
      "command": "node",
      "args": ["/你的路径/wind.ai/bin/wind.mjs", "mcp"]
    }
  }
}
```

## 配上 X / 小红书 / 微博 / GitHub Key 即可满血

设置 `sorsaApiKey` 或环境变量 `WIND_SORSA_API_KEY` 可优先使用 Sorsa 读取 X。搜索和时间线各发送一次查询词或用户名，讨论串会用同一个帖子 ID 分别请求回复和引用。各接口只读取第一页，调用可能产生费用。

```bash
wind config set twitterApiIoKey "<TwitterAPI.io Key>"   # X 实时流 + 回复树 + 引战 Quote
wind config set tikhubApiKey "<TikHub Key>"             # 小红书笔记+热评 + 微博搜索+热搜榜
wind config set githubToken "<GitHub Token>"            # GitHub 限额 60 -> 5000 次/小时
```

## 云托管网关（账号 + 额度）

```bash
npm run gateway   # 自托管加固网关：LRU 缓存 + 每 IP 限流 + Dockerfile + 账号/额度系统
```

| 接口 | 消耗额度 | 说明 |
|---|---|---|
| `POST /api/signup` `{ email, name? }` | 免费 | 发放 `wind_live_…` Key（服务端只存 SHA-256 哈希）+ **免费额度**（`WIND_FREE_CREDITS`，默认 200） |
| `GET /api/sweep?q=…` | 1 | 联邦扫瓜；**命中缓存免费** |
| `GET /api/whois?target=…` | 2 | 身份实锤 + 内嵌风评 `reputation` |
| `GET /api/rep?target=…` | 2 | 公开风评报告 |
| `GET /api/me` | 免费 | 账号信息、余额、近期用量账本 |
| `POST /api/redeem` `{ code }` | 免费 | 兑换手动充值码（`WIND_REDEEM_CODES="CODE:CREDITS,…"`） |
| `POST /api/checkout` `{ pack_id }` | 免费 | 创建 **Stripe Checkout** 支付会话 → `{ checkout_url, session_id }`（需 `WIND_STRIPE_SECRET_KEY`；默认三档：starter 1,000 额度 / $9、pro 6,000 / $49、max 30,000 / $199，可用 `WIND_CREDIT_PACKS` 覆盖） |
| `POST /api/topup` | 支付回调 | **Stripe** `checkout.session.completed`（校验 `stripe-signature`，`WIND_STRIPE_WEBHOOK_SECRET`），或 LemonSqueezy / 爱发电 / 微信支付通用回调（HMAC-SHA256 `X-Wind-Signature`），按 `external_id` 幂等 |
| `GET /api/pricing` | 免费 | 免费额度、各接口单价、充值包、`checkout_enabled`、充值链接 |

- **支付只需 3 个环境变量**：`WIND_STRIPE_SECRET_KEY`、`WIND_STRIPE_WEBHOOK_SECRET`，并在 Stripe 后台把 webhook 指向 `POST /api/topup`（事件 `checkout.session.completed`）。付款成功即自动到账，重放幂等。

- 响应头带 `X-Wind-Credits-Remaining` / `X-Wind-Credits-Charged`；额度耗尽返回 **HTTP 402** 与 `{ code: "insufficient_credits", topup_url }`。
- `WIND_REQUIRE_ACCOUNT=1` 可关闭匿名访问；`WIND_GATEWAY_KEYS` 静态 Key 仍供站长无限额度使用。
- **自带 Key（BYOK）永久免费**——CLI 与 Skill 在本地用用户自己的 Key 跑；云托管只是「省事」的付费层。

## 许可协议

[Apache-2.0](./LICENSE) · 欢迎贡献，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
