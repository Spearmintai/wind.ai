---
schema: wind.context-pack.v1
slug: hypit-growth-path
generated_at: 2026-12-24T06:12:21.248Z
verdict: 产品自燃 · 文章只是助燃
confidence: MEDIUM
sources: [github, web, hn]
---

# WIND CONTEXT PACK :: Hypit 爆火路径拆解：9 天 ≈885 → 13,621 Star，火是谁点的？
> 独立分析，仅基于公开数据（GitHub、X、公众号、Web），与 Hypit 无关联——感谢 Hypit 团队公开构建。Wind 原生时间线（2026-09-01 → 2026-12-24，30 个时间截断窗口）+ GitHub 发布/提交/Star 曲线采样 + 14 篇中英文报道与 30+ 社区信号

## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)
- **FACTS (事实像 — What Actually Happened):** 仓库 2026-07-29 创建，公开前 6 周每周提交 174–306 次；2026-09-14 17:04Z 发布首个 release v0.1.8（CLI + Release 驱动的 npm 发布），17:17Z @GithubProjects 发推，09-15 00:21Z（北京时间 08:21）甲木的AI笔记公众号发出首篇中文实测长文。Star 从 09-14 约 885 涨到 09-23 约 13,600（9 天约 +12,700，≈1,410/天），09-17→09-19 最陡（48 小时 +4,000）；10-10 约 19,300，11-16 约 29,200，12-23 GitHub API 实测 33,487★ / 4,003 fork。Hacker News 全程 0 条相关讨论，爆点发生在中文社区与 X。
- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** 媒体叙事是「00 后清北团队给 Agent 造了一门视频语言（SVML）」「开源 20 天 2 万 Star」；社区当时的氛围以中性工具兴奋为主（Wind 时间线 09-12→10-01 各窗口均为「中性信息流主导」，争议指数 0–72 低区间），最大的反对声来自 09-21 的 liangdabiao：「hypit要你安装10g 各种各样奇怪东西，效果一般…我自己开发一个hypit」（267★）。
- **BOTTOM LINE:** 引爆的不是哪一篇文章，而是 09-14 17:04Z 那个「第一天就能 npx 安装」的 release：13 分钟后 X 推文到场，8 小时后中文公众号实测到场，48 小时内 11 个补丁 release 把 Windows、凭证、Seedance 兼容全修了一遍。文章只是把「一句话复刻爆款」翻译成了创作者听得懂的话——Star 曲线在 09-17 自己拐了弯，媒体大稿（特工宇宙 10-10、AI新榜 11-16）到场时，最陡的那一段已经过去了。

## 2. VERIFIED CHRONICLE (编年史时间线)
> Native timeline attached (wind.timeline.v1 · 114d): each beat reconstructs the scene at that time (mood, voices, quote, receipts).
- `2026-09-15 10:23` [GitHub] **社区（第三方）**: 公开后 Wind 时间线捕获的第一个信号不是官方仓库，而是第三方备份 fork：okletrinidindgren-rgb/hypit，描述直接写「Independent backup of hypit-ai/hypit」——有人怕仓库消失，先存一份。此时距 v0.1.8 release 约 17 小时。 — _「2026-09-12 → 2026-09-16」共 1 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：okletrinidindgren-rgb (github)。最关键事件：okletrinidindgren-rgb/hypit — Independent backup of hypit-ai/hypit。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: okletrinidindgren-rgb
  - Link: https://github.com/okletrinidindgren-rgb/hypit
- `2026-09-17 03:31` [Web] **搜索引擎 / 英文世界**: 官方仓库 hypit-ai/hypit 首次被 Bing 收录为 web 信号，摘要即 README 的「Clone any viral video with AI agents」与许可声明。同日（09-17 02:09Z）X 上 @songguoxiansen 发帖「把两个文件丢给 Codex…批量跑出 100 个爆款视频」——Star 曲线最陡的 48 小时（≈2,624 → ≈6,667）正是从这一天开始。 — _「2026-09-16 → 2026-09-20」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：feezzz (github)、github.com (web)。最关键事件：feezzz/ai-short-drama-hypit。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: feezzz, github.com
  - Link: https://github.com/hypit-ai/hypit
- `2026-09-19 15:57` [GitHub] **二次开发者**: 第一个垂直方向 fork：feezzz/ai-short-drama-hypit（AI 短剧）。从「备份」到「拿它做自己的东西」只用了 4 天。 — _同窗口第二条信号；风向仍为中性信息流主导（争议 0/100）。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: feezzz
  - Link: https://github.com/feezzz/ai-short-drama-hypit
- `2026-09-21 13:40` [GitHub] **质疑者 / 竞品 fork**: liangdabiao/video-clone-lite 公开拆台并自建替代品（267★）。这是爆火期第一声有分量的反对意见，恰好落在 Star 从 ≈10,600 冲向 ≈13,600 的峰值窗口里。 — _「2026-09-20 → 2026-09-23」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：liangdabiao (github)、Yeadon8888 (github)。最关键事件：liangdabiao/video-clone-lite。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: liangdabiao, Yeadon8888
  - Quote: "hypit要你安装10g 各种各样奇怪东西，效果一般。……那个hypit根本不行，我自己开发一个hypit，产出同款/同结构的新视频用于自己的内容，并且过程可控、可改。" — liangdabiao (https://github.com/liangdabiao/video-clone-lite)
  - Link: https://github.com/liangdabiao/video-clone-lite
- `2026-09-22 10:36` [GitHub] **生态（电商工作流）**: Yeadon8888/jev-hypit-commerce：把 Hypit 接进「商品 → 创作者匹配」的电商流水线（BM25/Qdrant 检索 + 人工审核 + 双品牌视频生产）。第三方开始把 Hypit 当「视频生产层」嵌进自己的系统，而不是当工具用。 — _同窗口第二条信号；风向：中性信息流主导（争议 0/100）。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: Yeadon8888
  - Link: https://github.com/Yeadon8888/jev-hypit-commerce
- `2026-09-26 14:04` [GitHub] **二次开发者**: coder2048hot/hypit-mythic-canvas-track——这一周只有 1 条公开信号，但官方连发 v0.2.13（09-23）、v0.2.15（09-25）、v0.2.16（09-26）；社区在观望，官方在补课。 — _「2026-09-23 → 2026-09-27」共 1 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：coder2048hot (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: coder2048hot
  - Link: https://github.com/coder2048hot/hypit-mythic-canvas-track
- `2026-09-28 04:51` [GitHub] **本地化 / Provider**: jijuxie/hypit-comfyui-local（ComfyUI 本地化）与 Cigano-agi/repo-reel-farm（葡语仓库视频农场）同日出现；次日 ghao0630-droid/hypit-h3-video-replica（Hypit + MiniMax H3 教程）。生态开始按「Provider / 教程 / 语言」分叉。 — _「2026-09-27 → 2026-10-01」共 3 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：ghao0630-droid (github)、jijuxie (github)、Cigano-agi (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: ghao0630-droid, jijuxie, Cigano-agi
  - Link: https://github.com/jijuxie/hypit-comfyui-local
- `2026-10-03 06:46` [GitHub] **中文二次开发**: ymh3753201/hypit-replication-toolkit：「Hypit 视频复刻智能体二次开发版：完整公开源码、费用保护、MiniMax H3 接入与中文部署指南」。「费用保护」四个字说明早期用户在意的不是效果，而是 API 账单。 — _「2026-10-01 → 2026-10-05」共 1 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：ymh3753201 (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: ymh3753201
  - Link: https://github.com/ymh3753201/hypit-replication-toolkit
- `2026-10-08 02:14` [GitHub] **镜像分发 / 官方架构升级**: kisswyp3113/hypit 等镜像仓库出现；同一天官方连发 v0.2.18（16:07Z）与 v0.3.0（20:14Z）——「domain-neutral language host and adaptive video authoring layer」，把 SVML 从「视频 DSL」抬成「领域无关的语言宿主」。 — _「2026-10-05 → 2026-10-09」共 1 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：kisswyp3113 (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: kisswyp3113
  - Link: https://github.com/kisswyp3113/hypit
- `2026-10-19 00:47` [GitHub] **GUI 生态**: SIDDZUE/Hypit-GUI：React + TypeScript 的浏览器版 SVML 编辑器与可视化时间线；同日 zhou1736948757-cpu/talking-head-production-skill（中文口播 + 125 张参考图）。「给 Agent 用的语言」开始长出「给人用的界面」。 — _「2026-10-16 → 2026-10-20」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：SIDDZUE (github)、zhou1736948757-cpu (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: SIDDZUE, zhou1736948757-cpu
  - Link: https://github.com/SIDDZUE/Hypit-GUI
- `2026-10-20 14:14` [GitHub] **Provider 生态**: monkeybad/hypit-provider-minimax-h3-public：第三方自托管 MiniMax H3 Provider；10-24 inematds/clone-viral-hypit（葡语 kit，Claude Code + fal）。模型/服务商被社区一层层剥出来做成可替换插件。 — _「2026-10-20 → 2026-10-24」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：monkeybad (github)、inematds (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: monkeybad, inematds
  - Link: https://github.com/monkeybad/hypit-provider-minimax-h3-public
- `2026-11-05 02:25` [GitHub] **全本地化**: ss-zxt/hypit-ollama-kit（一键复刻 + Ollama + qwen3，注明基于 CLI 0.3.1）；11-08 同作者 hypit-video-assistant（Windows 本地拆帧 + 本地视觉模型逐帧读图）。「不用付费 API 也能跑」成为社区主线。 — _「2026-11-04 → 2026-11-08」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：ss-zxt (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: ss-zxt
  - Link: https://github.com/ss-zxt/hypit-ollama-kit
- `2026-11-24 12:03` [GitHub] **平替 / 行业化**: Tao-of-Sailing/rea-video-free（「no paid video-generation API required」）；11-27 aimanplay/hypit-shop（跨境电商短视频矩阵与合规批产 Skill）。生态从「复刻 Hypit」走向「用 Hypit 做行业」。 — _「2026-11-23 → 2026-11-27」共 2 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：Tao-of-Sailing (github)、aimanplay (github)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: Tao-of-Sailing, aimanplay
  - Link: https://github.com/Tao-of-Sailing/rea-video-free
- `2026-12-21 09:09` [Web] **官方发布**: Releases 页被检索：v0.3.7 打包 @hypit/hypit@0.3.7、@hypit/video@0.2.6、@hypit/provider-hypihub@0.2.6、@hypit/noiz-audio@0.1.3；12-07 v0.3.8 接入 Noiz 音频/TTS。发布节奏从 9 月一天 5 个降到约一周 1 个。 — _「2026-12-20 → 2026-12-24」共 5 条信号，当时主流风向：中性信息流主导（争议指数 0/100）。头部声音：hypit-ai.com (web)、hypit.ai (web)、hypit.me (web)。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: hypit.ai, hypit-ai.com, hypit.me
  - Link: https://github.com/hypit-ai/hypit/releases
- `2026-12-23 13:32` [Web] **官方站点 / 卫星站**: hypit.ai 首页被检索：「10, 50, or 100+ per run · Fork, modify, self-host · Claude, Codex, any agent · BYOK or Hypit API · $0 open-source core」。同一周出现 hypit.me（12-18）、hypit-ai.com（12-19/22）、hypit.video（12-22）三个第三方或卫星站——SEO 寄生层开始长出来。 — _同窗口第 5 条信号；风向：中性信息流主导（争议 0/100）。_
  - Scene: 风向 中性信息流主导 (争议 0/100) · Voices: hypit.ai, hypit.me, hypit-ai.com, hypit.video
  - Link: https://hypit.ai/

## 3. KEY METRICS
- **STARS (2026-12-23):** 33,487★ (4,003 fork · 09-14 ≈885 → 09-23 ≈13,600 → 10-10 ≈19,300 → 11-16 ≈29,200)
- **IGNITION WINDOW:** 09-14 → 09-23 · 9 天 (≈ +12,700★（≈1,410★/天）；最陡 48h：09-17 → 09-19 ≈ +4,000★)
- **RELEASES:** 34 个 (v0.1.8 (09-14 17:04Z) → v0.3.8 (12-07)；09-14→09-17 共 11 个)
- **COMMITS / WEEK（公开前）:** 174 – 306 (Aug 6 周 31 → 187 → 174 → 306 → 237 → 179（09-10 周）→ 09-14 发布)
- **HACKER NEWS:** 0 条 (Wind 时间线 HN 窗口全程为空——没有走英文技术社区主论坛)
- **第三方仓库（Wind 捕获）:** 24+ (09-20 起：Provider / GUI / 本地化 kit / 教程 / 平替，横跨中英葡西)

## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)
| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |
| --- | --- | --- | --- |
| 引信：哪篇文章点燃的？ | 「开源即爆」的叙事：公众号写「9 月 7 号开源」，媒体写「开源 20 天 2 万 Star」「开源十天 16000 Star」。 | 可核验的第一颗火花是 09-14 17:04Z 的 v0.1.8 release（「CLI clarity and Release-driven npm publishing」）；13 分钟后 17:17Z @GithubProjects 发推；09-15 00:21Z 甲木公众号实测长文（称 .svml 为「视频版的 HTML」）；09-15 10:23Z 出现第一个公开备份 fork（「Independent backup of hypit-ai/hypit」）。09-07 开源的说法未找到独立证据。 | NARRATIVE |
| Star 曲线到底多陡 | 「20 天 2 万 Star」「两个月 3 万星」——听起来是一条匀速直线。 | star-history 曲线采样（±5%）：09-14 ≈885 → 09-15 ≈1,136 → 09-17 ≈2,624 → 09-19 ≈6,667 → 09-21 ≈10,622 → 09-23 ≈13,621 → 09-30 ≈17,144 → 10-10 ≈19,278 → 10-31 ≈25,837 → 11-16 ≈29,201 → 11-30 ≈31,069 → 12-07 ≈31,795；12-23 API 33,487★。前 9 天贡献了全程约 38% 的 Star；10-10 实际约 1.93 万，不是 2 万。 | VERIFIED |
| 是「一篇文章引爆」还是「产品自燃」 | 「被大 V 一条推/一篇公众号带火」。 | 公开前 6 周周提交 174–306；首个 release 已带 CLI + npm 发布流水线 + Release 驱动的 skill 安装（npx skills add hypit-ai/hypit -g）；09-14→09-17 48 小时内连发 11 个版本（v0.1.8→v0.2.5），修 Windows 媒体环境、跨平台凭证存储、Seedance m4a 兼容、npm 包解析。发布前它已经是一个能跑的产品，发布后 72 小时是补丁马拉松。 | VERIFIED |
| 中文社区是怎么接力翻译的 | 「中文创作者自来水」。 | 09-15 甲木（公众号/163，实测 + Kimi K3 配置）；09-17 @songguoxiansen（X，「批量跑出 100 个爆款视频，可以起号了」）；09-18 ai-bot.cn 收录；09-21 tapvid.ai（「Hypit 锚定的是什么，何时该走另一条路」）；09-22 CSDN《SVML 语法完全指南》；10-06 腾讯云开发者社区实测；10-10 特工宇宙长文；10-25 凤凰网「本周 AI 项目推荐」；11-15 新浪；11-16 AI新榜对话。节奏是「实测 → 语法教程 → 行业分析 → 媒体大稿」。 | VERIFIED |
| 反对声与争议 | 「几乎零差评」「社区一片叫好」。 | 09-21 liangdabiao/video-clone-lite（267★）公开吐槽：「hypit要你安装10g 各种各样奇怪东西，效果一般…那个hypit根本不行，我自己开发一个hypit」——反对者不是骂完就走，而是 fork 出竞品。09-27 窗口风向一度被 Wind 判为「群嘲玩梗与吃瓜看戏」（争议 72/100），但只有 1 条信号，置信度低。许可证是自定的「Hypit Open Source License」（GitHub 标 NOASSERTION，README 称 Apache-2.0 with conditions），不是标准 OSI 许可。 | SENTIMENT |
| 生态飞轮：社区到底贡献了什么 | 「开源社区自发共建 SVML 生态」。 | Wind 时间线 09-20→11-27 捕获 24 个第三方仓库：备份（09-15）→ 垂直 fork（09-19 AI 短剧）→ 竞品（09-21）→ Provider（09-28 ComfyUI、10-14 RunningHub、10-20 MiniMax H3）→ 教程/二次开发（09-29、10-03）→ GUI（10-19）→ 本地化 kit（10-24 葡语、11-05 Ollama、11-08 Windows 本地）→ 平替（11-24 rea-video-free）→ 电商矩阵（11-27）。12 月还冒出 3 个卫星站（hypit.me / hypit-ai.com / hypit.video）。 | VERIFIED |
| 团队与资本叙事 | 「00 后清北团队」「成员最小 09 后」「ARR 破百万美金」。 | 受访者自述（AI新榜 11-16，对话金群琳）：团队不到 10 人、base 深圳、多为 00 后；陈昱东北大光华本科、清华读研辍学、真格基金 AI 投资分析出身；金群琳清华计算机、智谱 CogVideoX 训练经历、CMU 朱俊彦组、港大博士在读；rpone 18 岁、B 站 4.6 万粉、代码贡献最多，在小红书黑客松巅峰赛被挖；可丽饼高二（2009 年生）、主导 launch campaign，因周流量 110k 的网站被小红书私信挖来。融资：2026-02 初心资本孵化、2026-08 真格第二笔。ARR 破百万美金、定价「比官方 API 贵很多」为受访者自述，未经审计。 | NARRATIVE |

## 5. ENTITY GRAPH (WHOIS)
- **陈昱东 Alvin** (创始人 / CEO): 北大光华本科，清华读研期间辍学创业；曾在真格基金做 AI 投资分析。2024 与金群琳在真格实习期间做 AI 虚拟人账号（全网 30 万粉）；2025-03 做 AI 工具聚合平台 → 2025-07 转回内容，TikTok AI 猫舞视频累计破亿播放 → 2025-12 推出无限画布形态的爆款复刻产品 → 2026-04 为北美创业公司做营销视频 → 2026-08 Hypit 诞生。团队成员多为其在小红书「BOSS 直聘」私信/赛事建联。
  - Signals: 北大光华本科 · 清华硕士辍学 | 真格基金 AI 投资分析 | 前史：AI 虚拟人 30 万粉 / AI 猫舞 TikTok 破亿播放 | 来源：AI新榜对话 2026-11-16（163.com）
- **金群琳 Kashorin** (联合创始人): 清华计算机本科（受访称上海高考第三）；曾在智谱 AI 参与 CogVideoX 视频生成模型训练；在 CMU 朱俊彦教授组做视觉共创；现港大博士在读。受访称 2026-02 获初心资本孵化、2026-08 获真格基金第二笔融资，ARR 已破百万美金（自述、未经审计）。
  - Signals: 清华计算机本科 | 智谱 CogVideoX 训练经历 | CMU 朱俊彦组 · 港大博士在读 | 融资：初心资本（2026-02）· 真格基金（2026-08）
- **鲨鱼 Rponeawa** (核心开发（18 岁）): 刚满 18 岁的独立开发者、B 站签约 UP 主（4.6 万粉，做过 7 条百万级播放视频）；陈昱东在小红书黑客松巅峰赛结识；AI新榜称其为 Hypit 仓库贡献代码最多的人。
  - Signals: B 站 4.6 万粉 | 仓库代码贡献量第一（媒体口径） | 来源：AI新榜 2026-11-16；特工宇宙 2026-10-10
- **可丽饼 Seraphina** (市场营销 / launch campaign（高二学生）): 2009 年生，高二在读；陈昱东在小红书刷到她做的周流量 110k 网站后私信建联；主导 Hypit 开源 launch campaign。
  - Signals: 周流量 110k 的网站（受访者口径） | 主导开源 launch campaign | 来源：AI新榜 2026-11-16
- **hypit-ai（GitHub 组织）** (官方仓库与发布主体): GitHub 组织 2026-04-06 创建，3 个公开仓库，332 followers；仓库 hypit-ai/hypit 创建于 2026-07-29T18:49Z，TypeScript，许可证 NOASSERTION（README 称 Hypit Open Source License / Apache-2.0 with conditions）；Twitter @hypitai，站点 hypit.ai。
  - Signals: 33,487★ · 4,003 fork（2026-12-23） | 34 releases：v0.1.8 (2026-09-14) → v0.3.8 (2026-12-07) | Topics: ai-agents, dsl, compiler, video-clone, ffmpeg

## 6. HARD RECEIPTS (PRIMARY ANCHORS)
- **[github]** [hypit-ai/hypit — 官方仓库](https://github.com/hypit-ai/hypit) — "Clone any viral video with AI agents. Not just a script, the whole workflow: swap the face, the words, the B-roll, ship 100 variants in one command, and get your 100M views."
- **[github]** [Releases · hypit-ai/hypit — v0.1.8 首个 release](https://github.com/hypit-ai/hypit/releases) — "v0.1.8 — CLI clarity and Release-driven npm publishing (2026-09-14T17:04:24Z)"
- **[x]** [@GithubProjects — 发布后 13 分钟的推文](https://x.com/GithubProjects/status/2099548071520841982) — "Hypit is an open-source video production system that enables AI coding agents to clone… (snowflake id → 2026-09-14T17:17:22Z)"
- **[web]** [甲木的AI笔记 — 首篇中文实测长文（163 转载）](https://www.163.com/dy/article/L6RREBEL0556KPC7.html) — "一个令人惊艳的开源项目，Agent 开始自己复刻爆款视频了!（2026-09-15 08:21 北京时间；文中称「9 月 7 号开源」「视频版的 HTML」）"
- **[x]** [@songguoxiansen — 中文 X 创作者实测](https://x.com/songguoxiansen/status/2100406693612126664) — "有了这套开源技术，我可以批量跑出100个爆款视频，可以起号了。我在油管找了一条百万播放的爆款知识短视频，把两个文件丢给Codex…（snowflake id → 2026-09-17T02:09:14Z）"
- **[web]** [AI工具集 ai-bot.cn 收录页](https://ai-bot.cn/hypit/) — "Hypit - 开源的AI 视频生成工具，自动复刻爆款视频（2026-09-18 14:24 北京时间）"
- **[github]** [liangdabiao/video-clone-lite — 爆火期最响的反对声（267★）](https://github.com/liangdabiao/video-clone-lite) — "hypit要你安装10g 各种各样奇怪东西，效果一般。……那个hypit根本不行，我自己开发一个hypit"
- **[web]** [TapVid — 行业分析（2026-09-21）](https://tapvid.ai/zh/blog/hypit-video-agent-route) — "Hypit 锚定的是什么，何时该走另一条路"
- **[web]** [CSDN — SVML 语法完全指南（2026-09-22 23:03 北京时间）](https://blog.csdn.net/gitblog_00578/article/details/152583499) — "如何读懂并写出你的第一个 .svml 视频脚本：Hypit SVML 语法完全指南"
- **[web]** [腾讯云开发者社区 — 实测解读（2026-10-06 23:01 北京时间）](https://developer.cloud.tencent.com/article/2755936) — "开源 Hypit 实测解读：让 Claude Code、Codex 一键复刻爆款视频结构"
- **[web]** [特工宇宙（腾讯新闻）— 开源 20 天 2 万 Star（2026-10-10 17:20 北京时间）](https://news.qq.com/rain/a/20261010A09SCQ00) — "开源十天，16000 个 Star，trendshift 连续三天力压 Cloudflare 和阿里的开源项目。十天收入超过 16 万港币……团队背景：陈昱东、金群琳、rpone、可丽饼"
- **[web]** [凤凰网 大风号 — 本周 AI 项目推荐（2026-10-25 16:35 北京时间）](https://feng.ifeng.com/c/8xVsRBGsNPb) — "本周AI 项目推荐｜Hypit、Synvas、Pexo…AI 视频赛道还有新玩家"
- **[web]** [新浪财经 — 又一个神级开源项目（2026-11-15 14:03 北京时间）](https://finance.sina.cn/2026-11-15/detail-iniyuykc2001841.d.html) — "又一个神级开源项目，让Agent一键复刻任何视频！"
- **[web]** [AI新榜「对话 AI Builder」— 对话金群琳Kashorin（2026-11-16 21:40 北京时间，163 转载）](https://www.163.com/dy/article/LBSTPU2E05567EZL.html) — "今年9月中旬刚刚开源，两个月后的现在，Github已突破3万星。……目前Hypit的ARR（年度经常性收入）已经做到破百万美金"
- **[web]** [star-history.com — Star 曲线（SVG 路径采样）](https://api.star-history.com/svg?repos=hypit-ai/hypit&type=Date) — "GitHub Stars 曲线（07-29 → 12-24，0 → 30K 轴）：09-15 ≈1.1K · 09-19 ≈6.7K · 09-23 ≈13.6K · 10-10 ≈19.3K · 10-31 ≈25.8K · 11-16 ≈29.2K · 12-07 ≈31.8K"

## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)
- 开源确切日期存疑：甲木公众号（09-15）称「9 月 7 号开源」；GitHub 首个 release 是 09-14 17:04Z；Wind 时间线首个公开信号是 09-15 10:23Z 的备份 fork。09-07 可能是仓库短暂公开或更早的 npm 预发布，未能独立验证。
- Star 曲线来自 star-history.com SVG 路径采样（按 repo 创建日 07-29 到 12-24 线性映射到 x 轴，0–30K 刻度换算），非逐日精确值，误差估计 ±5%；12-23 的 33,487★ 为 GitHub API 实测值，采样值约 32,961。
- Wayback/CDX 在本环境不可达，09-15 当天官方仓库 Star 数无法直接核验；09-14 前是否已有公开 star 未能确认。
- X 平台数据不完整（未配置 X token）：@GithubProjects、@songguoxiansen 两条推文的互动量未采集，也无法枚举更多大 V 转发；「X 上大量 Hypit 作品视频」只见于二手报道（特工宇宙、AI新榜）。
- Hacker News 全程 0 条相关讨论（Wind 时间线 HN 窗口检索为空）——本轮爆火没有经过英文技术社区主论坛，但不排除 HN 上存在未命中关键词的帖子。
- 「十天收入超过 16 万港币」「ARR 破百万美金」「初心孵化 / 真格两轮融资」均为媒体报道或受访者自述，未经审计。
- visionstory.ai 评测页标注日期 2026-07-06，早于仓库创建（07-29），疑为模板日期错误，未采信其日期。
- 微信公众号原文（甲木的AI笔记）只能通过 163 转载核验，微信侧阅读量/在看数未采集；知乎两篇教程返回反爬页（628 字节），日期未取得。
- 特工宇宙文中「开源十天 16000 Star」「约 30 位外部开发者 80 余 PR」「Trendshift 连续三天力压 Cloudflare/阿里」为媒体口径，Wind 未能独立核验 Trendshift 榜单。

<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->
