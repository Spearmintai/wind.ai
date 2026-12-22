---
schema: wind.context-pack.v1
slug: junhan-sun-jepa-live-check
generated_at: 2026-12-19T11:30:00.000Z
verdict: REAL WORK, OVERHYPED CLAIM · 有真货但营销严重透支
confidence: HIGH
sources: [github, hn, arxiv, web]
---

# WIND CONTEXT PACK :: 「彻底解决 JEPA」1200 万浏览 vs. 代码未开源与独立复现拆解
> Wind Live Check · 2026-12-19 · GitHub (.patch + Issues) + ArXiv + HN + Independent Replication

## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)
- **FACTS (事实像 — What Actually Happened):** 截至 12 月 19 日，12 月 13 日预告的新论文、代码与模型权重全部尚未发布；LeCun 在回复 👀 后明确降温称「JEPA 四年已有 4400 篇论文，We'll see the results」。但孙俊涵并非纯民科：其此前公开的 INTACT (arXiv:2607.26056) 与 SADL (arXiv:2611.21596) 确有扎实工程价值（推理仅 9.5ms、弱基线防坍塌有效），但独立复现（Spirtxiaoqi7/Sun-JEPA-Reappear）与官方仓库最新 Issue #16 显示：强基线上 SADL 无额外增益、未见过商品真机成功率 50%（低于 π0.5 的 80%），且干净训练路径存在复现缺口。
- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** 浙大计算机直博生孙俊涵（@DavidSunok47）于 12 月 13 日发推宣称「I've completely solved JEPA. A new era—the multimodal era—is coming. I will open-source it」，并称「LLMs really are the wrong path」，推文接近 1200 万浏览；微信群与二手媒体疯传 18M 纯视觉小模型 10-20 条仿真示范即可零样本真机迁移、双臂交接与语音调速，且获 LeCun 亲自认可。
- **BOTTOM LINE:** 手握两篇正经的 18M 机器人 JEPA 预印本，却用「彻底解决 JEPA + LLM 是错路」的 1200 万浏览大字报提前透支了六天——截至 12 月 19 日，新代码一行没放，LeCun 亲自端水降温，倒是把「解决了 JEPA」和「解决了具身智能」混为一谈的二手自媒体先高潮完了。

## 2. VERIFIED CHRONICLE (编年史时间线)
- `2026-07 / 08` [ArXiv / GitHub] **Junhan Sun (zju3dv)**: 发布 INTACT (arXiv:2607.26056) 并开源 zju3dv/INTACT-JEPA，去掉在线轨迹搜索，将规划延迟从 1.48s 压至毫秒级。 — _扎实的前期工作底座。_
- `2026-11-16` [ArXiv] **Junhan Sun et al.**: 发布 SADL 预印本 (arXiv:2611.21596)，在编码器端加入 Supply Regularizer 抑制 JEPA 表征坍塌，LeCun 曾简短回复 "Nice"。 — _未同行评审预印本，12 月 17 日更新 v2。_
- `2026-12-13` [X] **@DavidSunok47**: 发布「I've completely solved JEPA...」及「LLMs really are the wrong path」推文，迅速破千万浏览，引爆国内外 AI 圈与创投圈。 — _情绪与传播全面跑在代码前面。_
- `2026-12-14~15` [X / HN] **Yann LeCun / HN**: LeCun 呼吁冷静「We'll see the results」；HN 讨论区质疑「all very trust-me-bro until weights drop」。 — _海外技术社区迅速转入等实锤状态。_
- `2026-12-17~19` [GitHub] **Independent Replicators**: Spirtxiaoqi7/Sun-JEPA-Reappear 发布独立仿真复测数据；12 月 19 日 zju3dv/INTACT-JEPA#16 提出干净训练路径复现问题；12/13 预告的新权重仍未发布。 — _Wind 实时抓回的一手 GitHub 实锤。_

## 3. KEY METRICS
- **X POST REACH:** ~12M views (Dec 13 announcement)
- **DEC 13 CODE / WEIGHTS:** 0 released (As of Dec 19, 2026)
- **INTACT INFERENCE:** 9.5 ms (vs. 68.6 ms for π0.5 (real speed edge))
- **UNSEEN OBJECTS REAL:** 50% (20/40) (vs. 80% (32/40) for π0.5 in InSpatio report)

## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)
| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |
| --- | --- | --- | --- |
| 核心宣称 (12/13 爆火推文) | 「I've completely solved JEPA. A new era—the multimodal era—is coming. I will open-source it.」「LLMs really are the wrong path.」 | 截至 12 月 19 日，与该条多模态预告对应的新论文、代码、权重与公开 Demo 均未上线；GitHub 上出现的 open_solved_jepa 等仓库均为第三方基于旧作的社区猜测复现。 | OVERCLAIM |
| Yann LeCun 态度 | 二手传播口径渲染「图灵奖得主 LeCun 亲自点赞背书，JEPA 圣杯已被彻底打通」。 | LeCun 先回了一个 👀，随后在追问中明确降温：JEPA 四年已有约 4,400 篇论文，「He contributes to them. We'll see the results」，并强调学术想法变成技术革命需要数年。 | OVERCLAIM |
| SADL 防坍塌增益 (arXiv:2611.21596) | 彻底解决 JEPA 表征坍塌，单 epoch 内将坍塌率从 50% 降到 0%。 | 独立复现仓库 Sun-JEPA-Reappear 证实：在弱训练配置两室仿真中，加 SADL 成功率从 3/300 飙升至 227/300；但换到数据更足的强配置时，不加 SADL 已达 296/300，加上后为 292/300（无额外提升）。 | MIXED / CONTEXT |
| 真机八成成功率 & 复现性 | 网传 18M 小模型仅靠 10-20 条仿真示范即可零样本真机 80% 成功率，全面吊打 VLA。 | 影溯原始报告（arXiv:2612.21930v1）显示：80%（71/88）是「见过同款商品」成绩；未见过商品为 50%（20/40），低于同场 π0.5 的 80%（32/40），但 INTACT 胜在 9.5ms 极速推理。此外 zju3dv/INTACT-JEPA#16（12/19）指出干净训练路径尚未复现标题 Direct 成功率。 | BENCHMARK GAP |

## 5. ENTITY GRAPH (WHOIS)
- **Junhan Sun (孙俊涵)** (Ph.D. Student, Zhejiang University (CAD&CG)): 浙大计算机系一年级直博生，师从章国锋教授，与清华 AIR 赵昊团队合作。方向聚焦 World Models、JEPA 与具身智能，GitHub 1,003 followers，已公开 CLEAR-LeWM、INTACT、SADL 等项目。
  - Signals: GitHub: 11 repos / 1003 followers | Lab: ZJU State Key Lab of CAD&CG | Repos: zju3dv/INTACT-JEPA, zju3dv/SADL, DavidSunok/CLEAR-LeWM

## 6. HARD RECEIPTS (PRIMARY ANCHORS)
- **[github]** [Spirtxiaoqi7/Sun-JEPA-Reappear — Independent INTACT & SADL Replication](https://github.com/Spirtxiaoqi7/Sun-JEPA-Reappear) — "至于 12 月 13 日他说的那套，手里没有能和那条预告对应起来的权重，我也就没办法说已经复现成功了。"
- **[github]** [zju3dv/INTACT-JEPA Issue #16 — Clean INTACT training path reproducibility](https://github.com/zju3dv/INTACT-JEPA/issues/16) — "The repository does not provide a self-contained path to reproduce its headline Direct results."
- **[hn]** [HN Discussion: Has Junhan Sun cracked JEPA?](https://news.ycombinator.com/item?id=50897552) — "A PhD student at Zhejiang University named Junhan Sun claims he's completely solved JEPA and plans to open source it. Is there any real evidence backing this up?"
- **[github]** [DavidSunok Profile & .patch Commit Metadata](https://github.com/DavidSunok/DavidSunok) — "Ph.D. student at Zhejiang University. Selected work: INTACT, SADL, CLEAR-LeWM."

## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)
- 12 月 13 日预告的多模态新模型具体架构、代码与权重尚未公开，无法做最终代码级验证。
- 网传双臂交接（@HaoZhang623）与语音调速演示是否对应 12 月 13 日宣称的同一套模型，目前无公开权重可核对。
- 本次本地 Sweep 未配置 SOCIALDATA_API_KEY / TIKHUB_API_KEY，X 原帖评论区与小红书同门讨论未做直连抓取。

<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->
