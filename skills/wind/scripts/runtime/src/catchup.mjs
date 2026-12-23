/**
 * Offline Catch-Up Engine (`src/catchup.mjs`) — `wind catchup "<topic>" --since 90d`
 *
 * Answers the "drop off the grid for 3 months, come back and instantly regain full context" test:
 *   - Slices the requested window into chronological periods (e.g. 90d -> 3 monthly windows)
 *   - Per window: high-signal HN stories (points>40), GitHub star-surge repos created in window,
 *     ArXiv/Semantic Scholar, OpenReview, Bing/Baidu/Zhihu, WeChat Official Accounts & RSS feeds
 *   - Clusters milestones by topic token + cross-source resonance
 *   - Emits `catchup.wind.md` (World Delta Context Pack) + structured JSON
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  fetchJson,
  toIsoTime,
  clipText,
  slugify,
  getSetting,
  ensureWindHome,
  isExactTokenQuery,
  extractQueryTerms,
  textHasToken,
} from './utils.mjs';
import * as hn from './providers/hn.mjs';
import * as github from './providers/github.mjs';
import * as arxiv from './providers/arxiv.mjs';
import * as openreview from './providers/openreview.mjs';
import * as web from './providers/web.mjs';
import * as wechat from './providers/wechat-mp.mjs';
import * as x from './providers/x.mjs';
import * as xhs from './providers/xhs.mjs';
import { analyzeSentimentPulse } from './sentiment.mjs';
import { detectCrossSourceResonance, extractTopicTokens } from './recommender.mjs';
import { openLedger } from './ledger.mjs';

function parseDays(since) {
  if (!since) return 90;
  const m = String(since).trim().match(/^(\d+)\s*([hdw])$/i);
  if (!m) return 90;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  return u === 'd' ? n : u === 'w' ? n * 7 : Math.max(1, Math.round(n / 24));
}

function ghHeaders() {
  const token = getSetting('GITHUB_TOKEN', 'githubToken');
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * Build chronological windows covering `days` back from now (newest first).
 * 90d -> 3 windows of ~30d; 30d -> 2 windows of ~15d; 7d -> 2 windows of ~4d.
 */
export function buildCatchupWindows(days, nowMs = Date.now()) {
  const d = Math.max(1, Number(days) || 90);
  const count = d >= 60 ? 3 : d >= 14 ? 2 : 1;
  const spanMs = d * 86_400_000;
  const stepMs = Math.floor(spanMs / count);
  const windows = [];
  for (let i = 0; i < count; i++) {
    const end = nowMs - i * stepMs;
    const start = end - stepMs;
    const startD = new Date(start).toISOString().slice(0, 10);
    const endD = new Date(end).toISOString().slice(0, 10);
    windows.push({
      index: i,
      label: `${startD} → ${endD}`,
      start_ms: start,
      end_ms: end,
      start_iso: new Date(start).toISOString(),
      end_iso: new Date(end).toISOString(),
    });
  }
  return windows.reverse(); // oldest first for chronicle reading order
}

async function fetchHnWindow(query, win, limit = 6) {
  const startSec = Math.floor(win.start_ms / 1000);
  const endSec = Math.floor(win.end_ms / 1000);
  const filters = `created_at_i>${startSec},created_at_i<${endSec},points>25`;
  const data = await fetchJson(
    `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&numericFilters=${filters}&hitsPerPage=${limit}`,
    { timeoutMs: 8000 }
  );
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  // Algolia fuzzy-matches short tokens ("Hypit" → "hypothesis"): enforce exact token hits.
  const exact = isExactTokenQuery(query);
  const terms = exact ? extractQueryTerms(query) : [];
  return hits
    .filter((h) => {
      if (!exact) return true;
      const hay = `${h.title || ''} ${h.story_text || ''} ${h.url || ''}`.toLowerCase();
      return terms.some((t) => textHasToken(hay, t));
    })
    .map((h) => ({
    source: 'hn',
    kind: 'story',
    id: `hn-story-${h.objectID}`,
    title: h.title || '(untitled HN story)',
    author: h.author || 'unknown',
    published_at: toIsoTime(h.created_at_i || h.created_at),
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
    snippet: `HN ${h.points ?? 0} pts · ${h.num_comments ?? 0} comments`,
    metrics: { points: h.points ?? 0, comments: h.num_comments ?? 0 },
    signal_role: 'primary_or_launch',
  }));
}

async function fetchGithubWindow(query, win, limit = 4) {
  const q = `${query} created:${win.start_iso.slice(0, 10)}..${win.end_iso.slice(0, 10)} stars:>30`;
  try {
    const data = await fetchJson(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${limit}`,
      { headers: ghHeaders(), timeoutMs: 8000 }
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((r) => ({
      source: 'github',
      kind: 'repo',
      id: `gh-repo-${r.id}`,
      title: `${r.full_name} — ${clipText(r.description || '', 80)}`,
      author: r.owner?.login || 'unknown',
      published_at: toIsoTime(r.created_at),
      url: r.html_url,
      snippet: clipText(r.description || '', 400),
      metrics: { stars: r.stargazers_count ?? 0, forks: r.forks_count ?? 0 },
      signal_role: 'code_artifact',
    }));
  } catch {
    return [];
  }
}

/**
 * Run a 90-day (or arbitrary) catch-up retrospective for a topic.
 */
export async function runCatchup(topic, opts = {}) {
  const startedAt = Date.now();
  const days = parseDays(opts.since || opts.days);
  const limitPerWindow = Number(opts.limit) || 6;
  const query = String(topic || '').trim();
  if (!query) throw new Error('wind catchup requires a topic');

  const nowMs = opts.nowMs || Date.now();
  const windows = buildCatchupWindows(days, nowMs);

  // 1) Windowed HN + GitHub milestones (concurrent across windows)
  const windowTasks = windows.map(async (win) => {
    const [hnItems, ghItems] = await Promise.all([
      fetchHnWindow(query, win, limitPerWindow).catch(() => []),
      fetchGithubWindow(query, win, Math.max(2, Math.floor(limitPerWindow / 2))).catch(() => []),
    ]);
    return { win, items: [...hnItems, ...ghItems] };
  });

  // 2) Global live probes across ArXiv, OpenReview, Web (Bing/Baidu/Zhihu), WeChat MP, RSS, optional X/XHS
  const globalTasks = [
    arxiv.search(query, { limit: 6 }).catch(() => []),
    openreview.search(query, { limit: 4 }).catch(() => []),
    web.search(query, { limit: 8 }).catch(() => []),
    wechat.search(query, { limit: 6 }).catch(() => []),
    x.isConfigured() ? x.search(query, { limit: 6 }).catch(() => []) : Promise.resolve([]),
    xhs.isConfigured() ? xhs.search(query, { limit: 6 }).catch(() => []) : Promise.resolve([]),
  ];

  const [windowResults, ...globalLists] = await Promise.all([
    Promise.all(windowTasks),
    ...globalTasks,
  ]);

  const globalItems = [];
  for (const list of globalLists) {
    if (Array.isArray(list)) globalItems.push(...list);
  }

  // Exact-token guard for short brand/proper-noun topics ("Hypit" must not drag in
  // "hypothesis" / "Riemann hypothesis" noise from fuzzy search backends).
  if (isExactTokenQuery(query)) {
    const terms = extractQueryTerms(query);
    if (terms.length > 0) {
      const filtered = globalItems.filter((it) => {
        const hay = `${it.title || ''} ${it.snippet || ''} ${it.url || ''} ${it.author || ''}`.toLowerCase();
        return terms.some((t) => textHasToken(hay, t));
      });
      if (filtered.length > 0) globalItems.length = 0, globalItems.push(...filtered);
    }
  }

  // Filter global items to inside the catch-up window
  const cutoffMs = nowMs - days * 86_400_000;
  const inWindowGlobal = globalItems.filter((it) => {
    if (!it.published_at) return true;
    const t = Date.parse(it.published_at);
    return Number.isNaN(t) || t >= cutoffMs;
  });

  // 3) Assign global items to windows by published_at (fallback: latest window)
  const windowMilestones = windowResults.map(({ win, items }) => ({
    window: win.label,
    start: win.start_iso.slice(0, 10),
    end: win.end_iso.slice(0, 10),
    items: [...items],
  }));

  for (const it of inWindowGlobal) {
    const t = it.published_at ? Date.parse(it.published_at) : nowMs;
    let placed = false;
    for (const wm of windowMilestones) {
      if (t >= Date.parse(wm.start) && t <= Date.parse(wm.end) + 86_400_000) {
        wm.items.push(it);
        placed = true;
        break;
      }
    }
    if (!placed) windowMilestones[windowMilestones.length - 1].items.push(it);
  }

  // 4) Rank milestones per window (cross-source resonance + engagement + relevance)
  const allItems = [];
  for (const wm of windowMilestones) {
    const { items: withRes } = detectCrossSourceResonance(wm.items);
    withRes.sort((a, b) => scoreMilestone(b) - scoreMilestone(a));
    wm.items = dedupeItems(withRes).slice(0, limitPerWindow + 4);
    allItems.push(...wm.items);
  }

  // 5) Overall top milestones + entity tokens + sentiment pulse
  const { items: enrichedAll, resonant_clusters } = detectCrossSourceResonance(allItems);
  const topMilestones = dedupeItems(enrichedAll)
    .sort((a, b) => scoreMilestone(b) - scoreMilestone(a))
    .slice(0, 10);

  const tokenFreq = new Map();
  for (const it of allItems) {
    for (const t of extractTopicTokens(`${it.title || ''} ${it.snippet || ''}`)) {
      if (t.length < 3) continue;
      tokenFreq.set(t, (tokenFreq.get(t) || 0) + 1);
    }
  }
  const keyEntities = [...tokenFreq.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([token, count]) => ({ token, count }));

  const sentimentPulse = analyzeSentimentPulse(allItems);

  // Persist to World Ledger
  if (!opts.noLedger) {
    try {
      const ledger = await openLedger();
      if (ledger) {
        ledger.upsertSignals(allItems.slice(0, 60));
        ledger.close();
      }
    } catch {}
  }

  const report = {
    schema: 'wind.catchup.v1',
    topic: query,
    slug: slugify(query),
    days,
    since: `${days}d`,
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    window_count: windows.length,
    total_signals: allItems.length,
    key_entities: keyEntities,
    resonant_clusters,
    sentiment_pulse: sentimentPulse,
    windows: windowMilestones.map((wm) => ({
      window: wm.window,
      start: wm.start,
      end: wm.end,
      count: wm.items.length,
      milestones: wm.items.map(summarizeMilestone),
    })),
    top_milestones: topMilestones.map(summarizeMilestone),
  };

  report.markdown = compileCatchupMarkdown(report);
  return report;
}

function scoreMilestone(item) {
  const resCount = item.resonance?.count || 1;
  const m = item.metrics || {};
  const eng = (Number(m.points) || 0) + (Number(m.comments) || 0) * 1.5 + (Number(m.stars) || 0) * 0.4 + (Number(m.likes) || 0);
  return Math.log1p(Math.max(0, eng)) * (1 + 0.6 * (resCount - 1));
}

function dedupeItems(items) {
  const seen = new Map();
  for (const it of items) {
    const key = String(it.url || it.title || '').toLowerCase().replace(/\/+$/, '').split('#')[0];
    if (!key) continue;
    if (!seen.has(key)) seen.set(key, it);
  }
  return [...seen.values()];
}

function summarizeMilestone(it) {
  return {
    source: it.source,
    kind: it.kind,
    title: it.title,
    url: it.url,
    author: it.author,
    published_at: it.published_at,
    snippet: clipText(it.snippet || '', 260),
    metrics: it.metrics || {},
    resonance: it.resonance || { count: 1, sources: [it.source] },
  };
}

/**
 * Compile the AI-mountable World Delta Catch-Up Markdown (`catchup.wind.md`).
 */
export function compileCatchupMarkdown(report) {
  const r = report || {};
  const lines = [];
  lines.push('---');
  lines.push('schema: wind.catchup-pack.v1');
  lines.push(`topic: ${r.topic || ''}`);
  lines.push(`since: ${r.since || `${r.days || 90}d`}`);
  lines.push(`generated_at: ${r.generated_at || new Date().toISOString()}`);
  lines.push(`windows: ${r.window_count || 0}`);
  lines.push(`signals: ${r.total_signals || 0}`);
  lines.push('---');
  lines.push('');
  lines.push(`# WIND CATCH-UP PACK :: ${r.topic || ''} (Last ${r.days || 90} Days)`);
  lines.push('> Use this pack to instantly restore an offline agent to present-day context.');
  lines.push('');

  lines.push('## 1. ROOM MOOD / SENTIMENT PULSE');
  if (r.sentiment_pulse) {
    lines.push(`- **Dominant Mood:** ${r.sentiment_pulse.dominant_label_zh} (${r.sentiment_pulse.dominant_label_en})`);
    lines.push(`- **Controversy Index:** ${r.sentiment_pulse.controversy_index}/100 · polarization ${r.sentiment_pulse.polarization}`);
    lines.push(`- **Summary:** ${r.sentiment_pulse.summary_zh}`);
  }
  lines.push('');

  if (r.key_entities?.length) {
    lines.push('## 2. KEY ENTITIES & REPEATED TOKENS');
    lines.push(r.key_entities.map((e) => `\`${e.token}\` (${e.count})`).join(' · '));
    lines.push('');
  }

  if (r.resonant_clusters?.length) {
    lines.push('## 3. CROSS-SOURCE RESONANCE');
    for (const c of r.resonant_clusters.slice(0, 8)) {
      lines.push(`- **${c.cluster_key}** — ${c.sources.join(' + ')} (${c.titles.length} hits)`);
    }
    lines.push('');
  }

  lines.push('## 4. CHRONOLOGICAL CHRONICLE (BY WINDOW)');
  for (const wm of r.windows || []) {
    lines.push(`### ${wm.window} (${wm.count} signals)`);
    for (const m of wm.milestones || []) {
      const dt = m.published_at ? m.published_at.slice(0, 10) : 'no-date';
      const res = m.resonance?.count >= 2 ? ` [RESONANCE: ${m.resonance.sources.join('+')}]` : '';
      lines.push(`- \`${dt}\` **[${m.source}]** ${m.title}${res} — ${m.url || ''}`);
    }
    lines.push('');
  }

  lines.push('## 5. TOP MILESTONES (WHAT ACTUALLY CHANGED)');
  for (const m of r.top_milestones || []) {
    lines.push(`- **[${m.source}/${m.kind}]** ${m.title} (${m.published_at ? m.published_at.slice(0, 10) : 'no-date'}) — ${m.url || ''}`);
    if (m.snippet) lines.push(`  - ${m.snippet}`);
  }
  lines.push('');
  lines.push('<!-- Generated by Wind.ai `wind catchup` · mount into downstream reasoning -->');
  return lines.join('\n');
}

export function saveCatchup(report, { outDir = null } = {}) {
  const dir = outDir ? path.resolve(outDir) : path.join(ensureWindHome(), 'catchups');
  fs.mkdirSync(dir, { recursive: true });
  const slug = report.slug || slugify(report.topic || 'catchup');
  const mdPath = path.join(dir, `${slug}-catchup.wind.md`);
  const jsonPath = path.join(dir, `${slug}-catchup.json`);
  fs.writeFileSync(mdPath, (report.markdown || compileCatchupMarkdown(report)) + '\n', 'utf8');
  const { markdown, ...rest } = report;
  fs.writeFileSync(jsonPath, JSON.stringify(rest, null, 2) + '\n', 'utf8');
  return { mdPath, jsonPath, slug };
}
