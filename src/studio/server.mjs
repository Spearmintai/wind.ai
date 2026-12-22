/**
 * Wind Studio (`src/studio/server.mjs`) — Local Dark Bloomberg-Terminal Web Workbench (`wind studio`).
 *
 * Inspired by Hypit Studio + ByteDance Personalized Feed:
 *   1. For You Feed (个性推荐流 — Cross-Source Resonance + 👍 Boost / 👎 Mute real-time weight training)
 *   2. Hot Radar (实时热瓜与争议大盘 — 1-click Deep Sweep)
 *   3. World Ledger & Entity Graph (FTS5 搜索 + SVG 实体关系图谱 + Snapshot Diff 偷改检测)
 *   4. Watch Clock & Push (挂钟定时播报配置 + 飞书/企微/钉钉/Telegram/Discord/Desktop 一键试推)
 *   5. Dossiers Library (已编译 .dossier.html & .wind.md 卷宗陈列馆)
 *
 * Zero external dependencies — pure Node `node:http`, bound strictly to 127.0.0.1 by default.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { WIND_VERSION, getPacksDir } from '../utils.mjs';
import { runHot } from '../hot.mjs';
import { runSweep, PROVIDERS } from '../sweep.mjs';
import { runFeed, saveDailyBriefing } from '../feed.mjs';
import { loadInterestProfile, addTopic, removeTopic, muteTopic, recordFeedback } from '../recommender.mjs';
import { runWatchTick } from '../watch.mjs';
import { listConfiguredChannels } from '../notifier.mjs';
import { openLedger } from '../ledger.mjs';
import { snapshotAndDiff } from '../snapshot.mjs';
import { listPacks } from '../packs.mjs';

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data, null, 2));
}

async function readBody(req, maxBytes = 512_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function renderStudioHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-lang="zh">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Wind Studio v${WIND_VERSION} — Real-World Super Input Workbench</title>
<style>
  :root {
    --bg: #07080d;
    --bg2: #0d1019;
    --card: #121623;
    --border: rgba(255,255,255,0.09);
    --border2: rgba(255,255,255,0.18);
    --text: #eef1f7;
    --muted: #8f98b2;
    --purple: #a78bfa;
    --amber: #ff9a3c;
    --red: #ff4d6d;
    --gold: #f5c542;
    --green: #2ee59d;
    --cyan: #38bdf8;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); line-height: 1.55; }
  .app { display: grid; grid-template-columns: 248px 1fr; min-height: 100vh; }
  @media (max-width: 860px) { .app { grid-template-columns: 1fr; } .sidebar { border-right: 0; border-bottom: 1px solid var(--border); } }
  .sidebar { background: var(--bg2); border-right: 1px solid var(--border); padding: 20px 16px; display: flex; flex-direction: column; gap: 18px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 900; font-size: 18px; letter-spacing: -0.02em; }
  .brand-badge { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; background: linear-gradient(135deg, var(--purple), var(--amber), var(--red)); color: #07080d; font-family: var(--mono); font-size: 14px; font-weight: 900; }
  .nav { display: flex; flex-direction: column; gap: 6px; }
  .nav-btn { border: 1px solid transparent; background: transparent; color: var(--muted); text-align: left; padding: 10px 12px; border-radius: 10px; cursor: pointer; font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 9px; transition: all 0.15s ease; }
  .nav-btn:hover { background: rgba(255,255,255,0.04); color: var(--text); }
  .nav-btn.active { background: rgba(255,154,60,0.12); border-color: rgba(255,154,60,0.4); color: var(--amber); }
  .status-box { margin-top: auto; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; font-family: var(--mono); font-size: 11px; color: var(--muted); }
  .status-box strong { color: var(--text); }
  .main { padding: 26px 30px 64px; max-width: 1180px; width: 100%; }
  .topbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
  .topbar h1 { margin: 0; font-size: 24px; letter-spacing: -0.02em; }
  .sub { font-size: 13px; color: var(--muted); margin-top: 3px; }
  .btn { border: 1px solid var(--border2); background: var(--card); color: var(--text); font-family: var(--mono); font-size: 12px; padding: 8px 14px; border-radius: 9px; cursor: pointer; }
  .btn:hover { border-color: var(--amber); color: var(--amber); }
  .btn.primary { background: rgba(255,154,60,0.16); border-color: var(--amber); color: var(--amber); font-weight: 700; }
  .btn.sm { padding: 4px 9px; font-size: 11px; }
  .panel { display: none; }
  .panel.active { display: block; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; }
  .card-head { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
  .card-title { font-weight: 750; font-size: 15px; color: var(--text); text-decoration: none; }
  .card-title:hover { color: var(--amber); }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .chip { font-family: var(--mono); font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
  .chip.hot { border-color: rgba(255,77,109,0.5); color: var(--red); background: rgba(255,77,109,0.12); }
  .chip.ok { border-color: rgba(46,229,157,0.45); color: var(--green); background: rgba(46,229,157,0.1); }
  .chip.topic { border-color: rgba(167,139,250,0.45); color: var(--purple); background: rgba(167,139,250,0.12); }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 16px; }
  input[type="text"] { flex: 1; min-width: 220px; background: var(--bg2); border: 1px solid var(--border2); color: var(--text); padding: 9px 13px; border-radius: 9px; font-family: var(--sans); font-size: 14px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 820px) { .grid-2 { grid-template-columns: 1fr; } }
  .pulse-box { border-left: 4px solid var(--gold); background: rgba(245,197,66,0.09); padding: 12px 16px; border-radius: 0 10px 10px 0; margin: 14px 0; font-size: 13.5px; }
  .pre { background: #08090e; border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-family: var(--mono); font-size: 12px; overflow-x: auto; white-space: pre-wrap; max-height: 360px; overflow-y: auto; }
  .toast { position: fixed; bottom: 20px; right: 20px; background: #fff; color: #07080d; font-family: var(--mono); font-size: 12px; font-weight: 700; padding: 9px 15px; border-radius: 9px; opacity: 0; pointer-events: none; transition: opacity 0.2s; z-index: 99; }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
<div class="app">
  <aside class="sidebar">
    <div class="brand"><span class="brand-badge">W</span><span>Wind Studio</span></div>
    <div class="nav">
      <button class="nav-btn active" data-tab="feed">⚡ For You 推荐流</button>
      <button class="nav-btn" data-tab="radar">🔥 全网热瓜雷达</button>
      <button class="nav-btn" data-tab="sweep">🔎 深度扫瓜 &amp; 情绪</button>
      <button class="nav-btn" data-tab="ledger">📚 世界账本 &amp; Diff</button>
      <button class="nav-btn" data-tab="watch">⏰ 挂钟 &amp; 自动推送</button>
      <button class="nav-btn" data-tab="packs">🔨 卷宗 &amp; 锤锤包</button>
    </div>
    <div class="status-box" id="sidebar-status">Loading Wind runtime…</div>
  </aside>

  <main class="main">
    <!-- TAB 1: FOR YOU FEED -->
    <section class="panel active" id="tab-feed">
      <div class="topbar">
        <div>
          <h1>⚡ For You 个性情报推荐流</h1>
          <div class="sub">字节跳动式跨源共振排序 + 本地浏览兴趣自动学习（点 👍/👎 实时训练推荐权重）</div>
        </div>
        <button class="btn primary" id="btn-refresh-feed">刷新推荐流</button>
      </div>
      <div id="feed-clusters"></div>
      <div id="feed-list"><div class="card">点击「刷新推荐流」或正在加载实时情报…</div></div>
    </section>

    <!-- TAB 2: HOT RADAR -->
    <section class="panel" id="tab-radar">
      <div class="topbar">
        <div>
          <h1>🔥 全网热瓜与争议雷达</h1>
          <div class="sub">并发扫描 HN 高争议引战帖 · GitHub 飙升新库 · 知乎科技热议 · ArXiv · 微博热搜</div>
        </div>
        <button class="btn primary" id="btn-refresh-hot">立即扫描</button>
      </div>
      <div id="hot-list"><div class="card">点击「立即扫描」拉取最新热瓜…</div></div>
    </section>

    <!-- TAB 3: DEEP SWEEP -->
    <section class="panel" id="tab-sweep">
      <div class="topbar">
        <div>
          <h1>🔎 深度联邦扫瓜 + 自动情绪风向</h1>
          <div class="sub">自动深抓评论区对线树并计算主流情绪（恐惧/质疑/愤怒/嘲讽/撕裂）</div>
        </div>
      </div>
      <div class="row">
        <input type="text" id="sweep-input" placeholder="输入热点关键词、模型名、人名或仓库，例如 GPT-Ada / Junhan Sun JEPA" />
        <button class="btn primary" id="btn-run-sweep">深度扫瓜 (--deep)</button>
      </div>
      <div id="sweep-pulse"></div>
      <div id="sweep-list"></div>
    </section>

    <!-- TAB 4: WORLD LEDGER & SNAPSHOT DIFF -->
    <section class="panel" id="tab-ledger">
      <div class="topbar">
        <div>
          <h1>📚 持久化世界账本 (SQLite FTS5) &amp; 偷改监控</h1>
          <div class="sub">跨会话检索历史抓回的一手信号、实体图谱，并对任意 URL/Repo 做快照对比</div>
        </div>
        <button class="btn" id="btn-load-ledger">刷新账本</button>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 style="margin:0 0 10px;">🔎 FTS5 账本全文检索</h3>
          <div class="row">
            <input type="text" id="ledger-q" placeholder="搜索历史抓过的信号..." />
            <button class="btn" id="btn-search-ledger">搜索</button>
          </div>
          <div id="ledger-results"></div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 10px;">🕵️ Snapshot Diff（抓删帖/改 README）</h3>
          <div class="row">
            <input type="text" id="diff-target" placeholder="输入 URL 或 owner/repo" />
            <button class="btn primary" id="btn-run-diff">快照并比对</button>
          </div>
          <div id="diff-output"></div>
        </div>
      </div>
      <div class="card">
        <h3 style="margin:0 0 10px;">🕸️ 实体共现图谱 (Entity Graph)</h3>
        <div id="entity-graph"></div>
      </div>
    </section>

    <!-- TAB 5: WATCH CLOCK & PUSH -->
    <section class="panel" id="tab-watch">
      <div class="topbar">
        <div>
          <h1>⏰ 7×24 挂钟哨兵 &amp; 多通道推送</h1>
          <div class="sub">管理你关注的主题、屏蔽词，并立即试跑一次共振告警或生成今日情报简报</div>
        </div>
        <div class="row" style="margin:0;">
          <button class="btn primary" id="btn-watch-tick">立即跑一次哨兵检查</button>
          <button class="btn" id="btn-gen-brief">生成今日简报 (.md)</button>
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3 style="margin:0 0 10px;">⭐ 关注主题 (Watched Topics)</h3>
          <div class="row">
            <input type="text" id="topic-add-input" placeholder="添加关注词，如 openai / jepa / 机器人" />
            <button class="btn primary" id="btn-topic-add">添加</button>
          </div>
          <div class="chips" id="topics-list"></div>
          <h3 style="margin:18px 0 10px;">🚫 已屏蔽词 (Muted)</h3>
          <div class="row">
            <input type="text" id="topic-mute-input" placeholder="添加屏蔽词..." />
            <button class="btn" id="btn-topic-mute">屏蔽</button>
          </div>
          <div class="chips" id="muted-list"></div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 10px;">📡 推送通道状态</h3>
          <div id="channels-list"></div>
          <div class="sub" style="margin-top:12px;">命令行挂钟：<code>wind watch --interval 15 --daily "09:00,21:00" --desktop</code></div>
        </div>
      </div>
      <div id="watch-output"></div>
    </section>

    <!-- TAB 6: PACKS & DOSSIERS -->
    <section class="panel" id="tab-packs">
      <div class="topbar">
        <div>
          <h1>🔨 已编译卷宗 &amp; 锤锤包库</h1>
          <div class="sub">直接打开交互式双镜网页（事实像 vs 风向/媒体向）或导出 PNG 海报</div>
        </div>
        <button class="btn" id="btn-refresh-packs">刷新列表</button>
      </div>
      <div id="packs-list"></div>
    </section>
  </main>
</div>
<div class="toast" id="toast">OK</div>
<script>
(() => {
  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2200);
  }
  async function api(url, opts) {
    const res = await fetch(url, opts);
    return res.json();
  }

  // Tab navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + tab));
      if (tab === 'ledger') loadLedger();
      if (tab === 'packs') loadPacks();
      if (tab === 'watch') loadStatus();
    });
  });

  async function loadStatus() {
    const st = await api('/api/studio/status');
    const sb = document.getElementById('sidebar-status');
    const ls = st.ledger || {};
    sb.innerHTML =
      '<div><strong>Wind v' + esc(st.version) + '</strong></div>' +
      '<div>Ledger: ' + (ls.signals ?? 0) + ' signals · ' + (ls.entities ?? 0) + ' entities</div>' +
      '<div>X: ' + (st.providers.x ? 'ON' : 'off') + ' · XHS/WB: ' + (st.providers.xhs ? 'ON' : 'off') + '</div>' +
      '<div>OpenReview: ON · Local: ON</div>';

    // Render topics & muted & channels in Watch tab
    const topicsEl = document.getElementById('topics-list');
    topicsEl.innerHTML = Object.entries(st.interests?.topics || {}).map(([k, v]) =>
      '<span class="chip topic">' + esc(k) + ' (' + v + ')</span>'
    ).join('') || '<span class="sub">暂无</span>';

    const mutedEl = document.getElementById('muted-list');
    mutedEl.innerHTML = (st.interests?.muted || []).map((k) =>
      '<span class="chip hot">' + esc(k) + '</span>'
    ).join('') || '<span class="sub">暂无</span>';

    const chEl = document.getElementById('channels-list');
    chEl.innerHTML = (st.channels || []).map((c) =>
      '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);font-size:13px;">' +
      '<span>' + esc(c.name) + ' <span style="color:var(--muted);font-family:var(--mono);font-size:11px;">(' + esc(c.env) + ')</span></span>' +
      '<span class="chip ' + (c.ready ? 'ok' : '') + '">' + (c.ready ? 'READY' : 'off') + '</span></div>'
    ).join('');
  }

  async function loadFeed() {
    const box = document.getElementById('feed-list');
    box.innerHTML = '<div class="card">正在并发拉取全网实时候选并计算跨源共振…</div>';
    const data = await api('/api/studio/feed');
    const cl = document.getElementById('feed-clusters');
    cl.innerHTML = (data.resonant_clusters || []).length
      ? '<div class="pulse-box"><strong>🔥 跨源共振热词：</strong>' +
        data.resonant_clusters.map((c) => esc(c.cluster_key) + ' (' + esc(c.sources.join('+')) + ')').join(' · ') +
        '</div>'
      : '';

    box.innerHTML = (data.items || []).map((item, idx) => {
      const resChip = item.resonance?.count >= 2
        ? '<span class="chip hot">🔥 共振 ' + esc(item.resonance.sources.join('+')) + '</span>'
        : '<span class="chip">' + esc(String(item.source || 'web').toUpperCase()) + '</span>';
      const reasons = (item.match_reasons || []).map((r) => '<span class="chip topic">' + esc(r) + '</span>').join('');
      return '<div class="card">' +
        '<div class="card-head">' +
          '<div>' + resChip + ' <a class="card-title" href="' + esc(item.url || '#') + '" target="_blank" rel="noopener">' + esc(item.title) + '</a></div>' +
          '<div style="display:flex;gap:6px;">' +
            '<button class="btn sm" data-fb="like" data-idx="' + idx + '">👍 感兴趣</button>' +
            '<button class="btn sm" data-fb="mute" data-idx="' + idx + '">👎 屏蔽</button>' +
            '<button class="btn sm primary" data-dig="' + esc(item.suggested_query || item.title) + '">🔍 深挖</button>' +
          '</div>' +
        '</div>' +
        '<div class="sub">' + esc(item.why_hot || item.snippet || '') + '</div>' +
        '<div class="chips">' + reasons + '<span class="chip">score ' + esc(item.for_you_score) + '</span></div>' +
      '</div>';
    }).join('') || '<div class="card">暂无推荐结果</div>';

    box.querySelectorAll('[data-fb]').forEach((b) => {
      b.addEventListener('click', async () => {
        const action = b.getAttribute('data-fb');
        const item = data.items[Number(b.getAttribute('data-idx'))];
        await api('/api/studio/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, item }),
        });
        toast(action === 'like' ? '已提升该方向推荐权重' : '已屏蔽相关主题');
        loadStatus();
      });
    });
    box.querySelectorAll('[data-dig]').forEach((b) => {
      b.addEventListener('click', () => {
        document.getElementById('sweep-input').value = b.getAttribute('data-dig');
        document.querySelector('[data-tab="sweep"]').click();
        runDeepSweep();
      });
    });
  }

  async function loadHot() {
    const box = document.getElementById('hot-list');
    box.innerHTML = '<div class="card">正在扫描全网热瓜…</div>';
    const data = await api('/api/studio/hot');
    box.innerHTML = (data.top || []).map((it) =>
      '<div class="card"><div class="card-head"><div><span class="chip hot">#' + it.rank + ' ' + esc(it.category) + '</span> ' +
      '<a class="card-title" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a></div>' +
      '<button class="btn sm primary" data-dig="' + esc(it.suggested_query) + '">🔍 深度扫瓜</button></div>' +
      '<div class="sub">' + esc(it.why_hot) + '</div></div>'
    ).join('');
    box.querySelectorAll('[data-dig]').forEach((b) => {
      b.addEventListener('click', () => {
        document.getElementById('sweep-input').value = b.getAttribute('data-dig');
        document.querySelector('[data-tab="sweep"]').click();
        runDeepSweep();
      });
    });
  }

  async function runDeepSweep() {
    const q = document.getElementById('sweep-input').value.trim();
    if (!q) return;
    document.getElementById('sweep-pulse').innerHTML = '<div class="pulse-box">正在并发深抓多平台与高赞评论树…</div>';
    document.getElementById('sweep-list').innerHTML = '';
    const data = await api('/api/studio/sweep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, deep: true }),
    });
    const p = data.sentiment_pulse;
    document.getElementById('sweep-pulse').innerHTML = p
      ? '<div class="pulse-box"><strong>🌊 自动情绪风向：</strong>' + esc(p.summary_zh) + '</div>'
      : '';
    document.getElementById('sweep-list').innerHTML = (data.items || []).slice(0, 24).map((it) =>
      '<div class="card"><div class="card-head"><div><span class="chip">' + esc(it.source + '/' + it.kind) + '</span> ' +
      '<a class="card-title" href="' + esc(it.url || '#') + '" target="_blank" rel="noopener">' + esc(it.title) + '</a></div>' +
      '<span class="chip">' + esc((it.published_at || '').slice(0, 16).replace('T',' ')) + '</span></div>' +
      '<div class="sub">' + esc(it.snippet || '') + '</div></div>'
    ).join('');
    loadStatus();
  }

  async function loadLedger() {
    const q = document.getElementById('ledger-q').value.trim();
    const data = await api('/api/studio/ledger?q=' + encodeURIComponent(q));
    document.getElementById('ledger-results').innerHTML = (data.signals || []).slice(0, 12).map((s) =>
      '<div style="padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;">' +
      '<span class="chip">' + esc(s.source) + '</span> <a class="card-title" href="' + esc(s.url || '#') + '" target="_blank" rel="noopener">' + esc(s.title) + '</a>' +
      '<div class="sub">' + esc((s.snippet || '').slice(0, 140)) + '</div></div>'
    ).join('') || '<div class="sub">账本为空，先运行一次扫瓜或推荐流。</div>';

    const ents = data.graph?.entities || [];
    document.getElementById('entity-graph').innerHTML = ents.length
      ? '<div class="chips">' + ents.slice(0, 30).map((e) =>
          '<span class="chip topic">' + esc(e.type + ': ' + e.name + ' ×' + e.mention_count) + '</span>'
        ).join('') + '</div>'
      : '<div class="sub">暂无实体节点。</div>';
  }

  async function loadPacks() {
    const data = await api('/api/studio/packs');
    document.getElementById('packs-list').innerHTML = (data.packs || []).map((p) =>
      '<div class="card"><div class="card-head"><div><span class="chip ok">' + esc(p.verdict_badge || 'DOSSIER') + '</span> ' +
      '<a class="card-title" href="/packs/' + encodeURIComponent(p.slug) + '.dossier.html" target="_blank">' + esc(p.title) + '</a></div>' +
      '<a class="btn sm primary" href="/packs/' + encodeURIComponent(p.slug) + '.dossier.html" target="_blank">打开交互锤锤包 →</a></div>' +
      '<div class="sub">Slug: ' + esc(p.slug) + ' · ' + esc((p.generated_at || '').slice(0, 16).replace('T',' ')) + '</div></div>'
    ).join('') || '<div class="card">尚未编译本地卷宗。</div>';
  }

  document.getElementById('btn-refresh-feed').addEventListener('click', loadFeed);
  document.getElementById('btn-refresh-hot').addEventListener('click', loadHot);
  document.getElementById('btn-run-sweep').addEventListener('click', runDeepSweep);
  document.getElementById('btn-load-ledger').addEventListener('click', loadLedger);
  document.getElementById('btn-search-ledger').addEventListener('click', loadLedger);
  document.getElementById('btn-refresh-packs').addEventListener('click', loadPacks);

  document.getElementById('btn-run-diff').addEventListener('click', async () => {
    const target = document.getElementById('diff-target').value.trim();
    if (!target) return;
    document.getElementById('diff-output').innerHTML = '<div class="sub">抓取快照并比对中…</div>';
    const res = await api('/api/studio/diff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    document.getElementById('diff-output').innerHTML = '<div class="pre">' + esc(JSON.stringify(res, null, 2)) + '</div>';
  });

  document.getElementById('btn-topic-add').addEventListener('click', async () => {
    const topic = document.getElementById('topic-add-input').value.trim();
    if (!topic) return;
    await api('/api/studio/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add_topic', topic }),
    });
    document.getElementById('topic-add-input').value = '';
    toast('已添加关注主题: ' + topic);
    loadStatus();
  });

  document.getElementById('btn-topic-mute').addEventListener('click', async () => {
    const topic = document.getElementById('topic-mute-input').value.trim();
    if (!topic) return;
    await api('/api/studio/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mute_topic', topic }),
    });
    document.getElementById('topic-mute-input').value = '';
    toast('已屏蔽词: ' + topic);
    loadStatus();
  });

  document.getElementById('btn-watch-tick').addEventListener('click', async () => {
    document.getElementById('watch-output').innerHTML = '<div class="card">哨兵巡检中…</div>';
    const res = await api('/api/studio/watch-tick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    document.getElementById('watch-output').innerHTML = '<div class="card"><h3>巡检结果</h3><div class="pre">' + esc(JSON.stringify(res, null, 2)) + '</div></div>';
  });

  document.getElementById('btn-gen-brief').addEventListener('click', async () => {
    document.getElementById('watch-output').innerHTML = '<div class="card">正在生成每日情报简报…</div>';
    const res = await api('/api/studio/watch-tick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ forceBriefing: true }) });
    document.getElementById('watch-output').innerHTML = '<div class="card"><h3>简报已保存: ' + esc(res.daily_briefing?.path || '') + '</h3><div class="pre">' + esc(JSON.stringify(res, null, 2)) + '</div></div>';
  });

  loadStatus();
  loadFeed();
})();
</script>
</body>
</html>`;
}

export function createStudioServer(options = {}) {
  const cwd = options.cwd || process.cwd();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderStudioHtml());
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/studio/status') {
        let ledgerStats = null;
        try {
          const ledger = await openLedger();
          if (ledger) {
            ledgerStats = ledger.getStats();
            ledger.close();
          }
        } catch {}
        sendJson(res, 200, {
          ok: true,
          version: WIND_VERSION,
          ledger: ledgerStats,
          interests: loadInterestProfile(),
          channels: listConfiguredChannels(),
          providers: {
            x: PROVIDERS.x.isConfigured(),
            xhs: PROVIDERS.xhs.isConfigured(),
            openreview: true,
            hn: true,
            github: true,
          },
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/studio/feed') {
        const hours = Number(url.searchParams.get('hours')) || 24;
        const limit = Number(url.searchParams.get('limit')) || 12;
        const data = await runFeed({ hours, limit });
        sendJson(res, 200, data);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/studio/hot') {
        const hours = Number(url.searchParams.get('hours')) || 24;
        const top = Number(url.searchParams.get('top')) || 8;
        const data = await runHot({ hours, top });
        sendJson(res, 200, data);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/studio/sweep') {
        const body = JSON.parse((await readBody(req)) || '{}');
        if (!body.query) {
          sendJson(res, 400, { error: 'query required' });
          return;
        }
        const data = await runSweep(body.query, { deep: Boolean(body.deep), limit: 8 });
        sendJson(res, 200, data);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/studio/feedback') {
        const body = JSON.parse((await readBody(req)) || '{}');
        let profile;
        if (body.action === 'add_topic') profile = addTopic(body.topic, body.weight || 1.8);
        else if (body.action === 'remove_topic') profile = removeTopic(body.topic);
        else if (body.action === 'mute_topic') profile = muteTopic(body.topic);
        else profile = recordFeedback(body.item || {}, body.action || 'like');
        sendJson(res, 200, { ok: true, interests: profile });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/studio/ledger') {
        const q = url.searchParams.get('q') || '';
        const ledger = await openLedger();
        if (!ledger) {
          sendJson(res, 200, { ok: true, signals: [], graph: { entities: [], edges: [] } });
          return;
        }
        try {
          const signals = ledger.searchSignals(q, { limit: 30 });
          const graph = ledger.getEntityGraph({ limit: 40 });
          sendJson(res, 200, { ok: true, signals, graph, stats: ledger.getStats() });
        } finally {
          ledger.close();
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/studio/diff') {
        const body = JSON.parse((await readBody(req)) || '{}');
        if (!body.target) {
          sendJson(res, 400, { error: 'target required' });
          return;
        }
        const data = await snapshotAndDiff(body.target);
        sendJson(res, 200, data);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/studio/watch-tick') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const data = await runWatchTick({
          forceBriefing: Boolean(body.forceBriefing),
          desktop: Boolean(body.desktop),
        });
        sendJson(res, 200, data);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/studio/packs') {
        const localPacks = listPacks({ outDir: getPacksDir(cwd, false) });
        const globalPacks = listPacks({ global: true });
        const seen = new Set();
        const combined = [];
        for (const p of [...localPacks, ...globalPacks]) {
          if (seen.has(p.slug)) continue;
          seen.add(p.slug);
          combined.push(p);
        }
        sendJson(res, 200, { count: combined.length, packs: combined });
        return;
      }

      // Safely serve compiled dossier HTML files from local or global packs directory
      if (req.method === 'GET' && url.pathname.startsWith('/packs/')) {
        const rawFile = path.basename(decodeURIComponent(url.pathname.slice('/packs/'.length)));
        if (!/^[A-Za-z0-9_\u4e00-\u9fff.-]+\.(dossier\.html|wind\.md)$/.test(rawFile)) {
          sendJson(res, 400, { error: 'Invalid pack filename' });
          return;
        }
        const dirs = [getPacksDir(cwd, false), getPacksDir(cwd, true)];
        let found = null;
        for (const d of dirs) {
          const full = path.join(d, rawFile);
          if (fs.existsSync(full)) {
            found = full;
            break;
          }
        }
        if (!found) {
          sendJson(res, 404, { error: 'Pack not found' });
          return;
        }
        const ct = rawFile.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8';
        res.writeHead(200, { 'Content-Type': ct });
        res.end(fs.readFileSync(found, 'utf8'));
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });
}

export function startStudioServer({ port = 3399, host = '127.0.0.1', open = false, cwd = process.cwd() } = {}) {
  const server = createStudioServer({ cwd });
  server.listen(port, host, () => {
    const url = `http://${host}:${port}`;
    console.log(`\n⚡ Wind Studio v${WIND_VERSION} running at ${url}`);
    console.log(`   For You Feed · Hot Radar · World Ledger · Watch Clock · Dossiers`);
    console.log(`   Press Ctrl+C to stop.\n`);
    if (open) {
      if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', url], () => {});
      else if (process.platform === 'darwin') execFile('open', [url], () => {});
      else execFile('xdg-open', [url], () => {});
    }
  });
  return server;
}
