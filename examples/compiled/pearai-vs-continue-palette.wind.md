---
schema: wind.context-pack.v1
slug: pearai-vs-continue-palette
generated_at: 2026-12-19T12:05:00.000Z
verdict: UPSTREAM FORK & LICENSE CONTROVERSY · 开源合规争议
confidence: HIGH
sources: [github, hn]
---

# WIND CONTEXT PACK :: PearAI vs. Continue.dev: "Open-Source AI Editor" vs. Apache-2.0 License Fork Receipts
> Wind Code Palette · GitHub Repos + License Audit + YC Launch Pushback on HackerNews & X

## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)
- **FACTS (事实像 — What Actually Happened):** Developers inspecting PearAI's public `pearai-submodule` repository found it was a direct fork of Continue.dev (`continuedev/continue`, Apache-2.0) whose license file had been swapped to a custom restrictive license while removing/obscuring upstream Apache-2.0 attribution — triggering immediate HN/X backlash and a public apology + license restoration.
- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** YC-backed PearAI launched as an open-source AI code editor built to rival Cursor, rapidly gaining viral attention, stars, and funding buzz as a fresh community-driven alternative.
- **BOTTOM LINE:** Launched as the open-source Cursor killer; took HackerNews less than one afternoon to notice the engine was Continue.dev with the Apache-2.0 license swapped out — proving once again that `git log` always outlives the launch tweet.

## 2. VERIFIED CHRONICLE (编年史时间线)
- `2023-06` [GitHub] **Continue.dev**: Ships `continuedev/continue` under Apache-2.0 — open-source AI code assistant for VS Code and JetBrains. — _Established upstream prior art._
- `2024-09` [X / HN / GitHub] **PearAI (YC F24)**: Launches PearAI; developers inspect `pearai-submodule` and discover direct fork of Continue.dev with swapped custom license. — _Instant firestorm across HackerNews and X._
- `2024-09 (+24h)` [X / GitHub] **PearAI Founders**: Acknowledges mistake publicly, reverts the submodule license back to Apache-2.0, and credits Continue.dev prominently. — _Textbook demonstration of why code-level Palette checks matter._

## 3. KEY METRICS
- **UPSTREAM BASE:** Continue.dev (Apache-2.0 licensed open-source extension)
- **LICENSE SWAP:** Apache-2.0 → Custom (Reverted after community outcry (Sept 2024))
- **BACKLASH SPEED:** < 24 hours (Top of HackerNews & X dev timeline)
- **RESOLUTION:** Apology + Revert (Restored Apache-2.0 & explicit attribution)

## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)
| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |
| --- | --- | --- | --- |
| Core AI Sidebar & Indexing Submodule | Marketed during YC launch as PearAI's own open-source AI code editor experience. | `trypear/pearai-submodule` was directly forked from `continuedev/continue`, retaining Continue's core extension architecture, context providers, and GUI scaffolding. | FORK / WRAPPER |
| Open-Source License Compliance | Presented as open-source while adding a custom restrictive license preventing competitors from copying PearAI. | Apache-2.0 requires preserving upstream copyright notices and license terms on derived files; replacing LICENSE on a direct fork without clear attribution violated community norms and Apache-2.0 obligations. | LICENSE CONTROVERSY |
| Public Response & Remediation | Initially defended as standard forking practice while building additional integrations. | After Continue's founders and HN/X engineers posted direct commit diffs, PearAI's founders issued a public apology, restored Apache-2.0 licensing on the forked submodule, and added explicit attribution to Continue. | CORRECTION |

## 5. ENTITY GRAPH (WHOIS)
- **Continue (`continuedev/continue`)** (Upstream Apache-2.0 AI Code Assistant): Leading open-source VS Code & JetBrains AI assistant whose core extension architecture powered downstream forks.
  - Signals: Apache-2.0 | Upstream Prior Art | Open-Source Ecosystem
- **PearAI (`trypear`)** (YC F24 AI Code Editor): Open-source VS Code fork bundling AI tools; faced September 2024 fork/license backlash and subsequently restored Apache-2.0 compliance.
  - Signals: YC F24 | Restored Apache-2.0 | Reproducible via `wind palette`

## 6. HARD RECEIPTS (PRIMARY ANCHORS)
- **[github]** [continuedev/continue — Upstream Apache-2.0 Repository](https://github.com/continuedev/continue) — "Leading open-source AI code assistant licensed under Apache-2.0."
- **[github]** [trypear/pearai-app — PearAI Organization Repositories](https://github.com/trypear/pearai-app) — "Publicly auditable via `wind palette trypear/pearai-submodule continuedev/continue`."

## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)
- PearAI has continued iterating its editor and integrations since September 2024; this Palette documents the well-established September 2024 fork & license compliance episode.

<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->
