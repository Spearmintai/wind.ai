---
schema: wind.context-pack.v1
slug: junhan-sun-jepa-live-check
generated_at: 2026-12-24T06:30:00.000Z
verdict: OPEN-SOURCED, STILL ON TRIAL · 开源了，但还没答辩
confidence: HIGH
sources: [github, hn, arxiv, web]
---

# WIND CONTEXT PACK :: 「彻底解决 JEPA」→ INTACT-Zero 开源：1200 万浏览的预告，18 小时后交出了什么？
> Wind Live Check · 2026-12-24 更新 · GitHub (Roboparty/INTACT-Zero + Issues) + 项目页 + 独立复现 + HN

## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)
- **FACTS (事实像 — What Actually Happened):** 截至 12 月 24 日，仓库里是 61 个文件：一个项目页 + 17 段视频 + 17 张海报，没有一行训练/推理代码，没有模型权重，也没有 arXiv 论文——「开源」目前等于「公开实机录像」。项目页宣称 ~18M 策略、每任务 500–1,000 条仿真轨迹、RTX 5060 上 ~5 ms 推理、双机械臂 Piper 与 Luna V3 真机零样本执行；但消融（对比 ACT / Diffusion Policy）、未见物体成功率、去掉 JEPA 损失后性能掉多少等核心问题仍未回答——18 小时内 13 个 issue，第一条就是「我认为你仍然避重就轻」。
- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** 浙大计算机直博生孙俊涵（@DavidSunok47）于 12 月 13 日发推宣称「I've completely solved JEPA. A new era—the multimodal era—is coming. I will open-source it」，推文接近 1200 万浏览。12 月 23 日他真的把东西放出来了：RoboParty/INTACT-Zero 项目页上线——~18M 参数、纯仿真从零训练、零样本 sim-to-real，四段未剪辑实机长视频加三段「one more thing」，Apache-2.0，18 小时 247★。
- **BOTTOM LINE:** 从 1200 万浏览的大字报到 18 小时 247★ 的仓库，他确实把东西拿出来了，这次不是空头支票——四段 10–20 分钟的未剪辑实机长镜头，比大多数「精选 demo」诚实。但「彻底解决 JEPA」的答辩还没开始：没有论文、没有代码、没有权重、没有和 Diffusion Policy 的同台表格，「多模态新时代」也缩水成了一台 18M 的视觉-动作策略。先拿录像再答辩值得肯定，可「solved」两个字最终还得靠 baseline 表格来说。

## 2. VERIFIED CHRONICLE (编年史时间线)
- `2026-07 / 08` [ArXiv / GitHub] **Junhan Sun (zju3dv)**: 发布 INTACT (arXiv:2607.26056) 并开源 zju3dv/INTACT-JEPA，去掉在线轨迹搜索，将规划延迟从 1.48s 压至毫秒级。 — _扎实的前期工作底座。_
- `2026-11-16` [ArXiv] **Junhan Sun et al.**: 发布 SADL 预印本 (arXiv:2611.21596)，在编码器端加入 Supply Regularizer 抑制 JEPA 表征坍塌，LeCun 曾简短回复 "Nice"。 — _未同行评审预印本，12 月 17 日更新 v2。_
- `2026-12-13` [X] **@DavidSunok47**: 发布「I've completely solved JEPA...」及「LLMs really are the wrong path」推文，迅速破千万浏览，引爆国内外 AI 圈与创投圈。 — _情绪与传播全面跑在代码前面。_
- `2026-12-14~15` [X / HN] **Yann LeCun / HN**: LeCun 呼吁冷静「We'll see the results」；HN 讨论区质疑「all very trust-me-bro until weights drop」。 — _海外技术社区迅速转入等实锤状态。_
- `2026-12-17~19` [GitHub] **Independent Replicators**: Spirtxiaoqi7/Sun-JEPA-Reappear 发布独立仿真复测数据；12 月 19 日 zju3dv/INTACT-JEPA#16 提出干净训练路径复现问题；12/13 预告的新权重仍未发布。 — _Wind 实时抓回的一手 GitHub 实锤。_
- `2026-12-23 11:36Z` [GitHub] **Junhan Sun / RoboParty**: RoboParty/INTACT-Zero 仓库公开，12:57Z 首个 commit（作者 Junhan Sun），Apache-2.0；项目页 roboparty.github.io/INTACT-Zero 上线：~18M 策略、纯仿真从零训练、零样本 sim-to-real、未剪辑实机长视频。 — _「I will open-source it」兑现了一半：视频和项目页，不是代码。_
- `2026-12-23 晚 → 12-24 06:00Z` [GitHub Issues] **GitHub 社区**: 18 小时 247★ / 21 forks / 13 个 issue：#1「我认为你仍然避重就轻」、#9「有没有锐评这是什么水平的」、#10 要 ablations、#12「看起来不如 Diffusion Policy」、#13 指出左臂没抓起 E 仍照常移动。 — _吃瓜群众的第一反应：先要论文和 baseline 表格。_

## 3. KEY METRICS
- **X POST REACH:** ~12M views (Dec 13 announcement)
- **OPEN-SOURCED:** 247★ · 18h (RoboParty/INTACT-Zero · Apache-2.0 (Dec 24))
- **IN THE REPO:** 0 lines of code (61 files: 17 mp4 + 17 jpg + site; no weights, no paper)
- **MODEL CLAIM:** ~18M params (pure sim 500–1,000 traj/task · ~5 ms on RTX 5060)
- **OPEN ISSUES:** 13 in 18h (#1 「我认为你仍然避重就轻」)

## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)
| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |
| --- | --- | --- | --- |
| 核心宣称 (12/13 推文) → 12/23 开源 | 「I've completely solved JEPA. A new era—the multimodal era—is coming. I will open-source it.」「LLMs really are the wrong path.」 | 12 月 23 日上线的 INTACT-Zero 交付的是 ~18M 参数的机器人视觉-动作策略与实机长视频，不是预告里那个「多模态新时代」新模型；仓库无训练/推理代码、无权重、无 arXiv 论文，README 仅 606 字节。 | OVERCLAIM → PARTIAL |
| 「开源」到底开了什么 | 「I will open-source it」——全网以为代码、权重、论文会一起放出来。 | 61 个文件：1 个项目页 + 17 段 mp4 + 17 张 jpg + 字体/CSS/JS；初始 commit（12-23 12:57Z）作者为 Junhan Sun，Apache-2.0。没有 .py，没有 checkpoint。属于「公开实机录像 + 项目页」，不是可复现的代码开源。 | MIXED |
| 真机演示与指标 (自报) | 18M 小模型、纯仿真 500–1,000 条轨迹、零样本上真机，~5 ms 推理，RTX 5060 就能跑。 | 项目页给出 4 个单任务 + 1 个三任务联合策略的未剪辑长镜头（19:37 / 20:11 / 11:50 / 06:42 / 03:37），另有自主重抓、人工扰动下跟踪、多轮纠错三段短片；全部为自报成绩，无第三方复现，无与 ACT / Diffusion Policy 的同台对比。 | PROMISING / UNVERIFIED |
| 社区即时反应 (18 小时) | 「开源出来，给大伙看看呀」「是不是见证历史了，是不是要 AGI 了」。 | 13 个 issue：热评 #1「我认为你仍然避重就轻」列了五个问题（坍塌理论、物理信息保留、去掉 JEPA 损失后 BC 掉多少、未见物体/光照/位姿成功率、多模态体现在哪）；#10 要 ablations / scaling；#12「如果只是 demo 这样，看起来不如 Diffusion Policy」；#13 指出左臂没抓起 E 仍照常移动。 | SKEPTICAL |

## 5. ENTITY GRAPH (WHOIS)
- **Junhan Sun (孙俊涵)** (Ph.D. Student, Zhejiang University (CAD&CG)): 浙大计算机系一年级直博生，师从章国锋教授，与清华 AIR 赵昊团队合作。方向聚焦 World Models、JEPA 与具身智能，GitHub 1,003 followers，已公开 CLEAR-LeWM、INTACT、SADL 等项目；INTACT-Zero 的首个 commit 由其本人提交。
  - Signals: GitHub: 11 repos / 1003 followers | Lab: ZJU State Key Lab of CAD&CG | Repos: zju3dv/INTACT-JEPA, zju3dv/SADL, DavidSunok/CLEAR-LeWM
- **RoboParty** (Humanoid robotics company (roboparty.com)): 人形机器人公司，GitHub 92 个公开仓库，其中 DIY 人形原型机 roboto_origin 约 3,056★；INTACT-Zero 是其操作方向最新公开的仓库，项目页由 roboparty.github.io 托管。
  - Signals: 92 public repos | roboto_origin ★3,056 | INTACT-Zero ★247 (18h)

## 6. HARD RECEIPTS (PRIMARY ANCHORS)
- **[github]** [RoboParty/INTACT-Zero — Zero-Shot Sim-to-Real · ~18M Model](https://github.com/Roboparty/INTACT-Zero) — "Zero-shot sim-to-real manipulation with a ~18M policy. Trained purely in simulation from scratch (no pretraining) on 500–1,000 trajectories per task."
- **[web]** [INTACT-Zero Project Page — Uncut Real-Robot Recordings](https://roboparty.github.io/INTACT-Zero/) — "All recordings show autonomous zero-shot sim-to-real execution of ~18M-parameter policies at 1× real-time speed."
- **[github]** [INTACT-Zero Issue #1 — 「我认为你仍然避重就轻」](https://github.com/Roboparty/INTACT-Zero/issues/1) — "你应该发布的是具有明确理论证明或者是开源的模型，而不是这些视频。请尊重学术，不要瞎炒作"
- **[github]** [INTACT-Zero Issue #10 — Questions on ablations, scaling, and generalization](https://github.com/Roboparty/INTACT-Zero/issues/10) — "How does INTACT-Zero compare against standard visuomotor baselines (e.g., ACT or Diffusion Policy) trained on the same 500–1,000 simulated trajectories and domain randomization setup?"
- **[github]** [INTACT-Zero Issue #12 — 「看起来不如 Diffusion Policy 啊」](https://github.com/Roboparty/INTACT-Zero/issues/12) — "如果只是demo这样，看起来不如Diffusion Policy 啊"
- **[github]** [Spirtxiaoqi7/Sun-JEPA-Reappear — Independent INTACT & SADL Replication](https://github.com/Spirtxiaoqi7/Sun-JEPA-Reappear) — "至于 12 月 13 日他说的那套，手里没有能和那条预告对应起来的权重，我也就没办法说已经复现成功了。"
- **[github]** [zju3dv/INTACT-JEPA Issue #16 — Clean INTACT training path reproducibility](https://github.com/zju3dv/INTACT-JEPA/issues/16) — "The repository does not provide a self-contained path to reproduce its headline Direct results."
- **[hn]** [HN Discussion: Has Junhan Sun cracked JEPA?](https://news.ycombinator.com/item?id=50897552) — "A PhD student at Zhejiang University named Junhan Sun claims he's completely solved JEPA and plans to open source it. Is there any real evidence backing this up?"
- **[github]** [DavidSunok Profile & .patch Commit Metadata](https://github.com/DavidSunok/DavidSunok) — "Ph.D. student at Zhejiang University. Selected work: INTACT, SADL, CLEAR-LeWM."

## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)
- INTACT-Zero 仓库目前不含训练/推理代码与模型权重（61 个文件中无 .py、无 checkpoint），无法做代码级复现；作者是否会在后续 commit 补齐未知。
- 项目页未给出与 ACT / Diffusion Policy 的同台基线、未见物体/光照/位姿变化成功率与消融数据（issue #1、#10 已提出）。
- 12 月 13 日预告的「多模态新模型」与本次 INTACT-Zero（机器人视觉-动作策略）是否为同一项工作，目前没有论文说明。
- 本次本地 Sweep 未配置 X 直连 key，X 原帖评论区与转发数据未做直连抓取。

<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->
