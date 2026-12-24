---
schema: wind.context-pack.v1
slug: devin-ai-engineer-demo
generated_at: 2026-12-24T08:00:00.000Z
verdict: SELECTIVE DEMO · 演示成立，产品能力存疑
confidence: MEDIUM
sources: [web, hn]
---

# WIND CONTEXT PACK :: Devin「首个 AI 软件工程师」：一段 1 分 50 秒的演示，被逐帧拆成了 25 分钟的质疑
> Wind Live Check · 2026-12-24 · Cognition Blog + Hacker News + IT之家/新智元 + 澎湃新闻 + The Register

## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)
- **FACTS (事实像 — What Actually Happened):** 2024-04，拥有 35 年经验的 YouTuber Internet of Bugs（Carl Brown）逐帧复现官方演示后指出：那单 Upwork 任务并非客户原始要求（客户要的是 EC2 操作说明，Devin 交的是代码）、Devin 反复调试的是它自己新建文件里的错误、演示时间戳显示前后相隔约 6 小时 20 分钟，而博主 35 分 55 秒就复现了同样的工作；HN 讨论 302 分。Cognition 当时仍为邀请制、未公开逐条回应，SWE-bench 的 13.86% 也只在随机 25% 子集上测得。2025-01 The Register 报道测试者称其「bad at its job」，但 Devin 2.0 仍在 2025-04 上线并把入门价降到 $20/月。
- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** 2024-03-12，Cognition 发布 Devin，称其为「全球首个 AI 软件工程师」：能自主规划、写码、调试、部署，在 SWE-bench 上无辅助解决 13.86% 的 issue（此前 SOTA 1.96%），官方演示里还接了一单 Upwork 真实工作——「程序员要失业了」的恐慌瞬间刷屏。
- **BOTTOM LINE:** Cognition 的发布博客把「We even tried giving Devin real jobs on Upwork and it could do those too!」写成了卖点，结果被一位 35 年工龄的工程师逐帧拆穿：客户要的是 EC2 操作说明，Devin 交的是代码；它满头大汗修的 bug，是它自己刚写出来的；演示里被剪掉的 6 个多小时，人类 36 分钟就干完了。Devin 后来确实在迭代（2.0、$20/月），但那段被剪辑过的 1 分 50 秒，至今没有未经剪辑的原始素材来替它作证。

## 2. VERIFIED CHRONICLE (编年史时间线)
- `2024-03-12` [Cognition Blog] **Cognition（Scott Wu）**: 发布《Introducing Devin, the first AI software engineer》：SWE-bench 13.86%、多个演示（含 Upwork 接单）、$21M A 轮（Founders Fund 领投），Devin 处于 early access。 — _HN 讨论 530 分；当日即有评论质疑 Upwork 任务「过于具体」。_
- `2024-03-16` [HN] **Hacker News 评论者**: 讨论中出现对 Upwork 演示的早期怀疑：「the client was asking for an unusually specific (for Upwork) ask… almost perfect example of a job to be given to an AI agent for testing purposes」。 — _此时距离逐帧打假还有近一个月。_
- `2024-04-09~12` [YouTube / HN] **Internet of Bugs（Carl Brown）**: 发布约 25 分钟的逐帧分析《Debunking Devin: "First AI Software Engineer" Upwork Lie Exposed》，指出任务不匹配、自建文件自修、时间戳显示 6 小时以上耗时；HN 302 分，博主本人在帖中回应。 — _争议从「能力夸大」升级为「演示是否误导」。_
- `2024-04-14~17` [IT之家 / 澎湃新闻] **中文科技媒体 / 澎湃新闻**: 新智元、IT之家、澎湃新闻等跟进报道；业内人士称质疑「有理有据」，并指出 Devin 仍未开放、外界认知几乎全部来自官方演示。 — _此时 Devin 仍未开放注册，只能邮件申请。_
- `2025-01-23` [The Register] **The Register**: 报道《Tool touted as 'first AI software engineer' is bad at its job, testers claim》，援引测试者对 Devin 的负面评价。 — _HN 讨论 119 分。_
- `2025-04-03` [Cognition Blog] **Cognition**: 发布 Devin 2.0：agent-native IDE、可并行运行多个 Devin，新套餐起价 $20/月。 — _未回应旧演示争议，也未公布新的第三方评测。_

## 3. KEY METRICS
- **SWE-BENCH (UNASSISTED):** 13.86% (随机 25% 子集；此前 SOTA 1.96%（Cognition 自报）)
- **DEMO WALL-CLOCK GAP:** ≈6h20m (演示时间戳 03-09 15:25 → 21:41（澎湃新闻）)
- **HUMAN REPRO TIME:** 35:55 (Internet of Bugs 复现同一 Upwork 任务（澎湃新闻）)
- **ENTRY PRICE (2025-04):** $20/月 (Devin 2.0 新套餐起价（Cognition Blog）)

## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)
| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |
| --- | --- | --- | --- |
| 「Devin 独立完成了 Upwork 真实任务」 | 官方演示中，Devin 像人类工程师一样接下 Upwork 订单并端到端交付。 | 逐帧复现显示：客户原始要求是 AWS EC2 上的操作说明，Devin 并未按此交付；它调试的 visualize_detections.py、update_image_ids.py 等文件并不在客户仓库中，是 Devin 自己新建的；演示前后时间戳相隔约 6 小时 20 分，博主复现仅用 35 分 55 秒。 | SELECTIVELY EDITED |
| 「SWE-bench 13.86%，远超 SOTA」 | Devin 解决了 13.86% 的真实 GitHub issue，是此前最好模型的 7 倍。 | Cognition 自己注明：仅在随机 25% 子集上评估；Devin 是 unassisted，而其他模型是 assisted（被告知需修改哪些文件）；完整技术报告当时未发布，只称「we plan to publish a more detailed technical report soon」。 | NEEDS CONTEXT |
| 「Devin 演示是假的」 | Devin 的演示纯属造假，产品名不副实。 | 这是博主基于逐帧复现的指控，不是监管或司法结论；Cognition 未公开逐条回应，也未放出未剪辑素材。2025-01 The Register 报道测试者称其表现不佳；但 Devin 2.0 于 2025-04 正常发布。 | ALLEGATION · 未决 |
| 「首个 AI 软件工程师」 | Devin 是史上第一个能独立工作的 AI 软件工程师。 | 发布时 Devin 仅处于 early access（需申请 waitlist）；HN 当日即有评论质疑「first」的措辞，并称 Upwork 演示任务「像是为测试专门设计的」。 | MARKETING |

## 5. ENTITY GRAPH (WHOIS)
- **Cognition（Cognition AI / Cognition Labs）** (应用 AI 实验室，Devin 开发方): 由 Scott Wu 等创立的 AI 编程公司，2024-03-12 发布 Devin 并获 Founders Fund 领投的 $21M A 轮；后推出 Devin 2.0，并于 2025-07 收购 Windsurf。
  - Signals: Devin | $21M Series A（Founders Fund） | Scott Wu, CEO
- **Internet of Bugs（Carl Brown）** (YouTube 频道主 / 35 年经验软件工程师): 以逐帧复现官方演示的方式质疑 Devin 宣传视频，视频在 HN 获 302 分；本人在 HN 讨论串（carlbrown）中称演示描述与视频内容不符是「a lie, pure and simple」。
  - Signals: 约 25 分钟逐帧分析 | HN 302 分 | carlbrown on HN

## 6. HARD RECEIPTS (PRIMARY ANCHORS)
- **[cognition]** [Introducing Devin, the first AI software engineer](https://cognition.com/blog/introducing-devin) — "We even tried giving Devin real jobs on Upwork and it could do those too!"
- **[hn]** [Debunking Devin: "First AI Software Engineer" Upwork Lie Exposed [video]（HN item 40008109，302 分）](https://hn.algolia.com/api/v1/items/40008109) — "The company said in the description of the demo video that Devin did something in the demo video that Devin clearly did not do in the demo video. That's a lie, pure and simple, and no statements made elsewhere can make that lie any less a lie."
- **[ithome]** [世界首个 AI 程序员 Devin 视频竟造假？博主逐帧解析，Devin 代码任务完成很糟糕（新智元）](https://www.ithome.com/0/761/728.htm) — "博主自己复制了 Devin 尝试做的任务，花费了大约 36 分钟。然而，Devin 用了至少 6 个小时，甚至可能超过一天。"
- **[thepaper]** [澎湃新闻：全球首个AI程序员Devin造假？业内人士：质疑有理，但程序员已离不开AI](https://baijiahao.baidu.com/s?id=1796537828913854686&wfr=spider&for=pc) — "演示视频的前部分显示是3月9日下午3时25分，但后半部分的时间段却显示的是9日21时41分，这意味着Devin处理工作前后有6个小时20分钟的间隔。而卡尔在自己实际操作的过程中，仅花了35分55秒就可以复现Devin的工作。"
- **[cognition]** [Devin 2.0](https://cognition.com/blog/devin-2) — "Today, we're excited to announce Devin 2.0: a new agent-native IDE experience for working with Devin, along with a flexible new plan starting at $20."
- **[theregister]** [Tool touted as 'first AI software engineer' is bad at its job, testers claim](https://www.theregister.com/2025/01/23/ai_developer_devin_poor_reviews/) — "Tool touted as 'first AI software engineer' is bad at its job, testers claim"

## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)
- Cognition 未公开逐条回应 Internet of Bugs 的指控，也未发布演示视频的未剪辑原始素材或 SWE-bench 的完整技术报告（发布时称「we plan to publish a more detailed technical report soon」）。
- Devin 发布时仍为邀请制，第三方无法独立复现官方演示；The Register 2025-01 测试者评价所依据的测试方法本档案未逐条核实。
- 部分二手转述把打假视频写作「Devin AI: The demo was fake?」；本档案核实到的原始视频标题为《Debunking Devin: "First AI Software Engineer" Upwork Lie Exposed》（YouTube ID tNmgmwEtoWE）。该视频所在平台在本环境不可直连，故以 HN 条目作为回执。

<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->
