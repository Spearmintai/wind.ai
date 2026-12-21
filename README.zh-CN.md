<p align="center">
  <img alt="Wind.ai — 全球首个面向 AI Agent 的现实世界超级输入引擎" src="./assets/wind-hero.svg" width="100%">
</p>

<h3 align="center">全球首个面向 AI Agent 的现实世界超级输入引擎 · The First Real-World Super Input Engine for AI Agents</h3>
<p align="center"><em>你的 Agent 比现实慢了 6 个月，给它装上和你一样的冲浪吃瓜网速。</em></p>

<p align="center">
  <a href="https://spearmintai.github.io/wind.ai/"><strong>在线主页</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#一键安装"><strong>一键安装</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#实时热瓜雷达wind-hot"><strong>热瓜雷达</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#三大实战样板"><strong>实战样板</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="#mcp-server-接入"><strong>MCP 接入</strong></a>
  &nbsp;&bull;&nbsp;
  <a href="./README.md"><strong>English</strong></a>
</p>

---

## 为什么需要 Wind？

**你不需要再换一个 Agent，你正在用的 Coding Agent 缺的是当下现实世界的实时一手上下文。**

- **知识截断日让大模型沦为局外人**：决定创业转身速度、科研防 Scoop、创投尽调与一线吃瓜的全部 Alpha，都集中在 **最近 72 小时到 6 个月**。
- **传统 AI 搜索（Exa / Perplexity / Google）还在爬滞后的 SEO 静态网页**：只看官方公关通稿，完全抓不到评论区里的同行打脸。
- **真正的一手活水活在实时社交张力里**：HackerNews 毒舌评论、GitHub Issue 与 Commit `.patch` 真实邮箱、ArXiv 预印本、知乎/百度/必应实时热帖、X 引战转发（Quotes）、小红书打脸楼，以及你浏览器刚亲眼刷过的页面。

**Wind** 同时提供 **Agent Skill + 零依赖 CLI + 原生 Stdio MCP Server**，无缝接入 **Claude Code、Codex、Cursor、Gemini CLI 和 Claude Desktop**，每次调查自动编译 **双态产物（Dual Payloads）**：

1. **产物 A — 给 AI 挂载的机器状态包（`.wind/packs/<slug>.wind.md`）**：消除人类废话，浓缩实体图谱、时间轴、矛盾调色盘、硬证据与明确未证实边界。
2. **产物 B — 给人类发群裂变的「毒舌锤锤包」（`.wind/packs/<slug>.dossier.html`）**：单文件离线可打开的黑金网页，内置：
   - **「梦境 / 现实 / 对照」一键切换**（键盘按 **`D`** 秒切）
   - **一键导出 `<canvas>` PNG 分享图**：支持 **1200×630 横版分享卡（发 X / GitHub）** + **900×1400 竖版长图海报（发微信群 / 小红书）**
   - **一键复制发群文案**、**中英文双语切换** 与 **`--strict` 证据锁毒舌判词**（自动拦截无证据吐槽与端水废话）。

---

## 三大实战样板

### 1. 学术鉴瓜：孙俊涵「彻底解决 JEPA」（0 Key 5 秒实测）

<p align="center">
  <img alt="Wind.ai 5秒实战案例：孙俊涵 JEPA 独立复现与真机数据实锤" src="./assets/showcase-jepa-card.svg" width="100%">
</p>

### 2. 开源鉴抄调色盘（`PearAI vs. Continue.dev`）& 成本实锤（`DeepSeek-R1 600 万美元神话`）

<p align="center">
  <img alt="Wind.ai 开源调色盘与 DeepSeek 成本实锤样板" src="./assets/showcase-palette-pair.svg" width="100%">
</p>

> 全部三个公开实锤样板均已内置在 [`examples/`](./examples/) 与 [`examples/compiled/`](./examples/compiled/)。运行 `npm run examples` 或 `wind compile examples/junhan-sun-jepa-live-check.json --strict --open` 即可体验。

---

## 一键安装

**0 外部 npm 依赖 · 0 API Key 开箱即用**（仅需 Node.js 20+）。

```bash
# Claude Code / Codex / Cursor（通用 Agent Skills 标准）
npx skills add Spearmintai/wind.ai -g

# Claude Code Plugin Marketplace
claude plugin marketplace add Spearmintai/wind.ai
claude plugin install wind@wind-skills

# Gemini CLI 扩展
gemini extensions install https://github.com/Spearmintai/wind.ai

# 本地独立 CLI
git clone https://github.com/Spearmintai/wind.ai.git && cd wind.ai && npm link
wind doctor
```

---

## 实时热瓜雷达（`wind hot`）

互联网热点 48 小时就凉。直接敲一行：
```bash
wind hot --hours 24 --top 5 --pretty
```
并行扫描 **HackerNews 高争议引战帖（高评论/点赞比）**、**今日 GitHub 飙升新仓库（★/小时增速）**、**最新 ArXiv AI 论文** 与 **知乎中文科技热议**，直接吐出当下最热 Top 5 靶子及下一跳 `wind sweep` 命令，让你比所有自媒体早几小时出手。

---

## CLI 常用命令

```bash
wind hot --pretty                                                # 实时热瓜雷达 Top 5
wind sweep "Junhan Sun JEPA" --since 7d --pretty                 # 多源联邦排序扫瓜（0 Key）
wind palette trypear/pearai-submodule continuedev/continue       # 深度代码调色盘（递归目录树/依赖/协议/提交）
wind whois DavidSunok                                            # 公开履历探针（GitHub 仓库/脱敏提交元数据 + 学术 + HN）
wind recent --hours 24 --pretty                                  # 读取本机 Chrome/Edge 最近浏览（Node 22.13+ `node:sqlite`）+ ~/.wind/recent.jsonl
wind compile examples/deepseek-r1-6m-cost-check.json --strict --open  # 严格证据锁编译双态包裹
```

---

## MCP Server 接入

内置零依赖 Stdio MCP Server（暴露 `wind_hot`、`wind_sweep`、`wind_palette`、`wind_whois`、`wind_recent`、`wind_compile`），直接写入 Claude Code / Cursor / Codex / Claude Desktop 配置：

```json
{
  "mcpServers": {
    "wind": {
      "command": "node",
      "args": ["/你的路径/wind/bin/wind.mjs", "mcp"]
    }
  }
}
```

## 许可协议

[Apache-2.0](./LICENSE) · 欢迎贡献，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
