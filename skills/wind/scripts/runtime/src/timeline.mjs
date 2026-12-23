/**
 * Native Time-Series Timeline Engine (`src/timeline.mjs`) — `wind timeline "<query>" [--since 30d]`
 *
 * A search engine can truncate by time (`before:` / `after:` / date ranges). Wind does the same,
 * natively, across every backend that supports it, and then reconstructs the SCENE of each slice:
 *
 *   - Time-truncated queries PER WINDOW (not a global search re-sorted by date):
 *       HN       → Algolia `numericFilters=created_at_i>start,created_at_i<end`
 *       GitHub   → `created:YYYY-MM-DD..YYYY-MM-DD`
 *       X        → native `since:YYYY-MM-DD until:YYYY-MM-DD` operators (when configured)
 *       ArXiv    → `submittedDate:[YYYYMMDDHHMM TO YYYYMMDDHHMM]` (range-truncated, then bucketed)
 *       Reddit   → fetched then bucketed by `created_utc` (public search has no date operator)
 *       Web / 公众号 / 小红书 / OpenReview → fetched then bucketed by `published_at`
 *
 *   - Each window becomes a native Chronicle beat with its own SCENE:
 *       mood at that time (Sentiment Pulse on window-local signals only), controversy index,
 *       top voices, top signals, pushback quotes, receipts, source breakdown, engagement.
 *
 *   - Cross-window: anchors (Day 0 / Peak / Latest), inflections (mood shifts & spikes),
 *     and a markdown Context Pack (`timeline.wind.md`) for agents.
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
import * as arxiv from './providers/arxiv.mjs';
import * as openreview from './providers/openreview.mjs';
import * as web from './providers/web.mjs';
import * as wechat from './providers/wechat-mp.mjs';
import * as reddit from './providers/reddit.mjs';
import * as x from './providers/x.mjs';
import * as xhs from './providers/xhs.mjs';
import { buildArxivDateFilter } from './providers/arxiv.mjs';
import { buildXTimeQuery } from './providers/x.mjs';
import { analyzeSentimentPulse } from './sentiment.mjs';
import { openLedger } from './ledger.mjs';

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Window math
// ---------------------------------------------------------------------------

/**
 * Parse a since window ("24h", "7d", "30d", "12w", "6m", "1y") into whole days.
 */
export function parseTimelineDays(since) {
  if (since === undefined || since === null || since === '') return 30;
  if (typeof since === 'number') return Math.max(1, Math.round(since));
  const m = String(since).trim().match(/^(\d+(?:\.\d+)?)\s*([hdwmy])$/i);
  if (!m) return 30;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  const days = u === 'h' ? n / 24 : u === 'd' ? n : u === 'w' ? n * 7 : u === 'm' ? n * 30 : n * 365;
  return Math.max(1, Math.round(days));
}

/**
 * Build chronological windows covering `days` back from now (oldest first).
 * Auto bucket count: ≤7d → daily; ≤14d → 7; ≤45d → 10; longer → 12.
 */
export function buildTimelineWindows(days, { buckets, nowMs = Date.now() } = {}) {
  const d = Math.max(1, Number(days) || 30);
  let count;
  if (buckets) count = Math.max(1, Math.min(48, Math.round(Number(buckets))));
  else if (d <= 7) count = d;
  else if (d <= 14) count = 7;
  else if (d <= 45) count = 10;
  else count = 12;
  count = Math.max(1, Math.min(count, d));

  const spanMs = d * DAY_MS;
  const start0 = nowMs - spanMs;
  const stepMs = Math.floor(spanMs / count);
  const windows = [];
  for (let i = 0; i < count; i++) {
    const start = start0 + i * stepMs;
    const end = i === count - 1 ? nowMs : start0 + (i + 1) * stepMs;
    const startIso = new Date(start).toISOString();
    const endIso = new Date(end).toISOString();
    const startD = startIso.slice(0, 10);
    const endD = endIso.slice(0, 10);
    const spanDays = (end - start) / DAY_MS;
    windows.push({
      index: i,
      label: spanDays <= 1.5 ? startD : `${startD} → ${endD}`,
      start_ms: start,
      end_ms: end,
      start_iso: startIso,
      end_iso: endIso,
      days: Math.round(spanDays * 10) / 10,
    });
  }
  return windows;
}

/**
 * Build chronological windows for an ABSOLUTE date range [startMs, endMs) (oldest first).
 * Used by `wind timeline --from 2026-09-12 --to 2026-10-02 --buckets 21` to slice historical events.
 */
export function buildTimelineRange(startMs, endMs, { buckets } = {}) {
  const spanMs = Math.max(DAY_MS, endMs - startMs);
  const d = Math.max(1, Math.round(spanMs / DAY_MS));
  let count;
  if (buckets) count = Math.max(1, Math.min(48, Math.round(Number(buckets))));
  else if (d <= 7) count = d;
  else if (d <= 14) count = 7;
  else if (d <= 45) count = 10;
  else count = 12;
  count = Math.max(1, Math.min(count, d));
  const stepMs = Math.floor(spanMs / count);
  const windows = [];
  for (let i = 0; i < count; i++) {
    const start = startMs + i * stepMs;
    const end = i === count - 1 ? endMs : startMs + (i + 1) * stepMs;
    const startIso = new Date(start).toISOString();
    const endIso = new Date(end).toISOString();
    const spanDays = (end - start) / DAY_MS;
    windows.push({
      index: i,
      label: spanDays <= 1.5 ? startIso.slice(0, 10) : `${startIso.slice(0, 10)} → ${endIso.slice(0, 10)}`,
      start_ms: start,
      end_ms: end,
      start_iso: startIso,
      end_iso: endIso,
      days: Math.round(spanDays * 10) / 10,
    });
  }
  return windows;
}

/**
 * Parse an absolute date boundary: 'YYYY-MM-DD' or ISO string. Returns ms or NaN.
 */
export function parseTimelineDate(value) {
  if (value === undefined || value === null || value === '') return NaN;
  if (typeof value === 'number') return value;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(`${s}T00:00:00.000Z`);
  return Date.parse(s);
}

/**
 * The time-truncation clause for a given backend + window.
 * Pure function — exposed so callers/tests can inspect exactly how each engine is sliced.
 */
export function timeTruncatedQuery(source, query, win) {
  const q = String(query || '').trim();
  const startSec = Math.floor(win.start_ms / 1000);
  const endSec = Math.floor(win.end_ms / 1000);
  switch (source) {
    case 'hn': {
      const numeric_filters = `created_at_i>${startSec},created_at_i<${endSec}`;
      return {
        source: 'hn',
        backend: 'hn.algolia.com',
        numeric_filters,
        url: `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&numericFilters=${numeric_filters}`,
      };
    }
    case 'github': {
      const created = `created:${win.start_iso.slice(0, 10)}..${win.end_iso.slice(0, 10)}`;
      return { source: 'github', backend: 'api.github.com/search/repositories', q: `${q} ${created}`, created };
    }
    case 'arxiv':
      return { source: 'arxiv', backend: 'export.arxiv.org', date_filter: buildArxivDateFilter(win) };
    case 'x':
      return { source: 'x', backend: 'twitter advanced_search', query: buildXTimeQuery(q, win) };
    case 'reddit':
      return {
        source: 'reddit',
        backend: 'reddit search.json',
        post_filter: { min_created_utc: startSec, max_created_utc: endSec },
        note: 'public reddit search has no date operator → fetched then bucketed by created_utc',
      };
    default:
      return { source, note: 'fetched then bucketed by published_at' };
  }
}

// ---------------------------------------------------------------------------
// Time-truncated fetchers (one slice per window)
// ---------------------------------------------------------------------------

function exactMatcher(query) {
  if (!isExactTokenQuery(query)) return null;
  const terms = extractQueryTerms(query);
  if (terms.length === 0) return null;
  return (haystack) => {
    const hay = String(haystack || '').toLowerCase();
    return terms.some((t) => textHasToken(hay, t));
  };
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

async function fetchHnWindow(query, win, limit) {
  const trunc = timeTruncatedQuery('hn', query, win);
  const enc = encodeURIComponent(query);
  const n = Math.max(3, Math.min(20, Math.ceil(limit / 2)));
  const [storiesRes, commentsRes] = await Promise.allSettled([
    fetchJson(`https://hn.algolia.com/api/v1/search?query=${enc}&tags=story&numericFilters=${trunc.numeric_filters}&hitsPerPage=${n}`, { timeoutMs: 8000 }),
    fetchJson(`https://hn.algolia.com/api/v1/search?query=${enc}&tags=comment&numericFilters=${trunc.numeric_filters}&hitsPerPage=${n}`, { timeoutMs: 8000 }),
  ]);
  const exact = exactMatcher(query);
  const items = [];

  if (storiesRes.status === 'fulfilled' && Array.isArray(storiesRes.value?.hits)) {
    for (const h of storiesRes.value.hits) {
      if (exact && !exact(`${h.title || ''} ${h.story_text || ''} ${h.url || ''}`)) continue;
      items.push({
        source: 'hn',
        kind: 'story',
        id: `hn-story-${h.objectID}`,
        title: h.title || '(untitled HN story)',
        author: h.author || 'unknown',
        published_at: toIsoTime(h.created_at_i || h.created_at),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        snippet: clipText(h.story_text || '', 450) || `HN ${h.points ?? 0} pts · ${h.num_comments ?? 0} comments`,
        metrics: { points: h.points ?? 0, comments: h.num_comments ?? 0 },
        signal_role: 'primary_or_launch',
      });
    }
  }
  if (commentsRes.status === 'fulfilled' && Array.isArray(commentsRes.value?.hits)) {
    for (const h of commentsRes.value.hits) {
      const text = String(h.comment_text || '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (exact && !exact(`${text} ${h.story_title || ''} ${h.story_url || ''}`)) continue;
      items.push({
        source: 'hn',
        kind: 'comment',
        id: `hn-comment-${h.objectID}`,
        title: `HN Comment on: ${h.story_title || `#${h.story_id}`}`,
        author: h.author || 'unknown',
        published_at: toIsoTime(h.created_at_i || h.created_at),
        url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        discussion_url: h.story_id ? `https://news.ycombinator.com/item?id=${h.story_id}` : null,
        snippet: clipText(text, 600),
        metrics: { points: h.points ?? 0 },
        signal_role: 'comment_pushback',
      });
    }
  }
  return items;
}

async function fetchGithubWindow(query, win, limit) {
  const trunc = timeTruncatedQuery('github', query, win);
  try {
    const data = await fetchJson(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(trunc.q)}&sort=stars&order=desc&per_page=${Math.max(1, Math.min(10, limit))}`,
      { headers: ghHeaders(), timeoutMs: 8000 }
    );
    const repos = Array.isArray(data?.items) ? data.items : [];
    return repos.map((r) => ({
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
 * Whole-span GitHub range query: `created:YYYY-MM-DD..YYYY-MM-DD` over the full span, sorted by
 * stars, then bucketed by `created_at`. Used when per-window GitHub queries would exhaust the
 * unauthenticated Search API budget (10 req/min) — a token raises it to 30 req/min.
 */
async function fetchGithubRange(query, { days = 30, nowMs = Date.now(), limit = 8 } = {}) {
  const startD = new Date(nowMs - days * DAY_MS).toISOString().slice(0, 10);
  const endD = new Date(nowMs).toISOString().slice(0, 10);
  const q = `${query} created:${startD}..${endD}`;
  try {
    const perPage = Math.max(5, Math.min(50, limit * 3));
    const data = await fetchJson(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${perPage}`,
      { headers: ghHeaders(), timeoutMs: 8000 }
    );
    const repos = Array.isArray(data?.items) ? data.items : [];
    return repos.map((r) => ({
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
 * Default per-window time-truncated fetch: HN + GitHub (when the budget allows) + X (when configured).
 * Exported for tests/injection.
 */
export async function defaultFetchWindow(query, win, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const sources = opts.sources ? String(opts.sources).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
  const want = (s) => !sources || sources.includes(s);
  const tasks = [];
  if (want('hn')) tasks.push(fetchHnWindow(query, win, limit).catch(() => []));
  if (want('github') && opts.github !== false) tasks.push(fetchGithubWindow(query, win, Math.max(2, Math.ceil(limit / 3))).catch(() => []));
  if (want('x') && x.isConfigured()) tasks.push(x.search(query, { limit: Math.max(3, Math.ceil(limit / 2)), dateRange: win, mode: 'top' }).catch(() => []));
  const settled = await Promise.allSettled(tasks);
  const items = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) items.push(...r.value);
  }
  return items;
}

/**
 * Default whole-span fetch for backends without a per-window date operator.
 * ArXiv is range-truncated to the whole span (`submittedDate:[start TO end]`); the rest are
 * fetched then bucketed by `published_at`.
 */
export async function defaultFetchGlobal(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const sources = opts.sources ? String(opts.sources).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
  const want = (s) => !sources || sources.includes(s);
  const nowMs = opts.nowMs || Date.now();
  const days = opts.days || 30;
  const span = opts.span && Number.isFinite(opts.span.start_ms) && Number.isFinite(opts.span.end_ms)
    ? opts.span
    : { start_ms: nowMs - days * DAY_MS, end_ms: nowMs };

  const tasks = [];
  if (want('web')) tasks.push(web.search(query, { limit: Math.max(6, limit) }).catch(() => []));
  if (want('wechat')) tasks.push(wechat.search(query, { limit: Math.max(4, Math.ceil(limit / 2)) }).catch(() => []));
  if (want('reddit')) tasks.push(reddit.search(query, { limit: Math.max(6, limit), since: `${days}d` }).catch(() => []));
  if (want('xhs') && xhs.isConfigured()) tasks.push(xhs.search(query, { limit: Math.max(4, Math.ceil(limit / 2)) }).catch(() => []));
  if (want('openreview')) tasks.push(openreview.search(query, { limit: 4 }).catch(() => []));
  if (want('arxiv')) tasks.push(arxiv.search(query, { limit: Math.max(4, Math.ceil(limit / 2)), dateRange: span }).catch(() => []));
  if (want('github') && opts.githubRange) tasks.push(fetchGithubRange(query, { days, nowMs, limit: Math.max(8, limit) }).catch(() => []));

  const settled = await Promise.allSettled(tasks);
  const items = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) items.push(...r.value);
  }
  // Exact-token guard for short brand/proper-noun queries ("Hypit" ≠ "hypothesis").
  if (isExactTokenQuery(query)) {
    const terms = extractQueryTerms(query);
    if (terms.length > 0) {
      const filtered = items.filter((it) => {
        const hay = `${it.title || ''} ${it.snippet || ''} ${it.url || ''} ${it.author || ''}`.toLowerCase();
        return terms.some((t) => textHasToken(hay, t));
      });
      if (filtered.length > 0) return filtered;
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// Scene reconstruction
// ---------------------------------------------------------------------------

export function engagementScore(it = {}) {
  const m = it.metrics || {};
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return (
    n(m.points) +
    n(m.comments) * 1.5 +
    n(m.stars) * 0.5 +
    n(m.forks) * 0.5 +
    n(m.likes) +
    n(m.retweets) * 1.5 +
    n(m.reposts) * 1.5 +
    n(m.replies) +
    n(m.quotes) * 1.5 +
    n(m.score) +
    (n(m.views) > 0 ? Math.log10(1 + n(m.views)) * 8 : 0)
  );
}

function dedupeItems(items) {
  const seen = new Map();
  for (const it of items) {
    if (!it) continue;
    const key = String(it.url || it.title || '').toLowerCase().replace(/\/+$/, '').split('#')[0];
    if (!key) continue;
    if (!seen.has(key)) seen.set(key, it);
  }
  return [...seen.values()];
}

function compactSignal(i) {
  return {
    source: i.source,
    kind: i.kind,
    title: i.title,
    url: i.url,
    published_at: i.published_at || null,
    author: i.author || null,
    snippet: i.snippet ? clipText(String(i.snippet), 280) : null,
    metrics: i.metrics || {},
    signal_role: i.signal_role || null,
  };
}

function topVoices(ranked) {
  const map = new Map();
  for (const it of ranked) {
    const author = String(it.author || '').trim();
    if (!author || /^(unknown|anonymous|weibo_user|web)$/i.test(author)) continue;
    const key = author.toLowerCase();
    const cur = map.get(key) || { author, sources: new Set(), count: 0, engagement: 0 };
    cur.count += 1;
    cur.engagement += engagementScore(it);
    if (it.source) cur.sources.add(it.source);
    map.set(key, cur);
  }
  return [...map.values()]
    .sort((a, b) => (b.count - a.count) || (b.engagement - a.engagement))
    .slice(0, 5)
    .map((v) => ({ author: v.author, sources: [...v.sources], count: v.count, engagement: Math.round(v.engagement) }));
}

function voiceLabel(v) {
  return `${v.author}${v.sources?.length ? ` (${v.sources.join('/')})` : ''}`;
}

/**
 * Reconstruct the scene of one time slice from signals published INSIDE that slice only.
 */
export function buildWindowScene(win, rawItems, { limit = 8, prev = null } = {}) {
  const deduped = dedupeItems(rawItems);
  const ranked = deduped
    .map((it) => ({ it, s: engagementScore(it) }))
    .sort((a, b) => b.s - a.s || String(a.it.published_at || '').localeCompare(String(b.it.published_at || '')))
    .map((x) => x.it);

  const sample = ranked.length ? ranked : [];
  const pulse = analyzeSentimentPulse(sample);
  const topSignals = sample.slice(0, 5).map(compactSignal);
  const voices = topVoices(sample);
  const source_counts = {};
  for (const it of sample) source_counts[it.source || 'web'] = (source_counts[it.source || 'web'] || 0) + 1;
  const engagement = Math.round(sample.reduce((a, it) => a + engagementScore(it), 0));

  const mood = {
    dominant_mood: pulse.dominant_mood,
    label_zh: pulse.dominant_label_zh,
    label_en: pulse.dominant_label_en,
    controversy_index: pulse.controversy_index,
    polarization: pulse.polarization,
    percentages: pulse.percentages,
  };

  let scene_summary_zh;
  let scene_summary_en;
  if (sample.length === 0) {
    scene_summary_zh = `「${win.label}」窗口内时间截断查询返回 0 条信号——这一时段没有公开讨论。`;
    scene_summary_en = `Window "${win.label}": time-truncated queries returned 0 signals — no public discussion in this slice.`;
  } else {
    const lead = topSignals[0];
    const voiceStr = voices.slice(0, 3).map(voiceLabel).join('、') || '—';
    scene_summary_zh = `「${win.label}」共 ${sample.length} 条信号，当时主流风向：${mood.label_zh}（争议指数 ${mood.controversy_index}/100）。头部声音：${voiceStr}。最关键事件：${lead?.title || '—'}${lead?.source ? ` [${lead.source}]` : ''}。`;
    scene_summary_en = `Window "${win.label}": ${sample.length} signals, room mood then: ${mood.label_en} (controversy ${mood.controversy_index}/100). Top voices: ${voices.slice(0, 3).map(voiceLabel).join(', ') || '—'}. Lead event: ${lead?.title || '—'}${lead?.source ? ` [${lead.source}]` : ''}.`;
  }

  const mood_shift = prev
    ? {
        changed: sample.length > 0 && prev.count > 0 && prev.mood.dominant_mood !== mood.dominant_mood,
        from: prev.mood.dominant_mood,
        to: mood.dominant_mood,
        controversy_delta: mood.controversy_index - prev.mood.controversy_index,
        engagement_delta: engagement - prev.engagement,
        count_delta: sample.length - prev.count,
      }
    : null;

  return {
    window: win.label,
    index: win.index,
    start: win.start_iso,
    end: win.end_iso,
    start_ms: win.start_ms,
    end_ms: win.end_ms,
    days: win.days,
    count: sample.length,
    engagement,
    mood,
    scene_summary_zh,
    scene_summary_en,
    top_voices: voices,
    top_signals: topSignals,
    quotes: pulse.top_pushback_quotes.slice(0, 3),
    source_counts,
    receipts: topSignals.map((s) => s.url).filter(Boolean),
    mood_shift,
    signals: ranked.slice(0, Math.max(limit, 10)).map(compactSignal),
  };
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

/**
 * Run the native time-series timeline for a query.
 * opts: { since (default '30d'), from, to (absolute range overrides since), buckets, limit, sources, nowMs, impl, noLedger, github }
 */
export async function runTimeline(query, opts = {}) {
  const startedAt = Date.now();
  const q = String(query || '').trim();
  if (!q) throw new Error('runTimeline requires a non-empty query');

  const fromMs = parseTimelineDate(opts.from);
  const toMs = parseTimelineDate(opts.to);
  const useRange = Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs > fromMs;
  const days = useRange ? Math.max(1, Math.round((toMs - fromMs) / DAY_MS)) : parseTimelineDays(opts.since ?? opts.days ?? '30d');
  const nowMs = useRange ? toMs : (opts.nowMs || Date.now());
  const rangeStartMs = useRange ? fromMs : nowMs - days * DAY_MS;
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const windows = useRange
    ? buildTimelineRange(fromMs, toMs, { buckets: opts.buckets })
    : buildTimelineWindows(days, { buckets: opts.buckets, nowMs });
  const impl = opts.impl || { fetchWindow: defaultFetchWindow, fetchGlobal: defaultFetchGlobal };
  // GitHub Search API allows 10 req/min unauthenticated (30 with a token): per-window `created:` queries
  // for ≤6 windows or with a token; otherwise one whole-span `created:` range query bucketed by created_at.
  const hasGithubToken = Boolean(getSetting('GITHUB_TOKEN', 'githubToken'));
  const githubPerWindow = opts.github !== false && (windows.length <= 6 || hasGithubToken);

  // 1) Per-window time-truncated queries (each window hits the backend with its own date range)
  const windowLists = await Promise.all(
    windows.map((win) => Promise.resolve(impl.fetchWindow(q, win, { limit, sources: opts.sources, github: githubPerWindow })).catch(() => []))
  );

  // 2) Whole-span probes for backends without per-window operators → bucketed by published_at
  const globalItems = (await Promise.resolve(
    impl.fetchGlobal(q, { limit: Math.max(limit, 8), sources: opts.sources, days, nowMs, span: { start_ms: rangeStartMs, end_ms: nowMs }, githubRange: opts.github !== false && !githubPerWindow })
  ).catch(() => [])) || [];

  // 3) Assign global items to the window that contains their published_at
  const buckets = windows.map((w) => [...(windowLists[w.index] || [])]);
  const undated = [];
  let beforeWindow = 0;
  const oldestStart = windows[0].start_ms;
  const lastIdx = windows.length - 1;
  for (const it of globalItems) {
    const t = it.published_at ? Date.parse(it.published_at) : NaN;
    if (Number.isNaN(t)) {
      undated.push(it);
      continue;
    }
    if (t < oldestStart) {
      beforeWindow += 1;
      continue;
    }
    if (t > nowMs) {
      buckets[lastIdx].push(it);
      continue;
    }
    const idx = windows.findIndex((w, i) => t >= w.start_ms && (i === lastIdx ? t <= w.end_ms : t < w.end_ms));
    if (idx !== -1) buckets[idx].push(it);
    else buckets[lastIdx].push(it);
  }

  // 4) Reconstruct each window's scene from window-local signals only
  const scenes = [];
  for (const win of windows) {
    const prev = scenes.length ? scenes[scenes.length - 1] : null;
    scenes.push(buildWindowScene(win, buckets[win.index], { limit, prev }));
  }

  const allSignals = dedupeItems(scenes.flatMap((s) => s.signals));
  const totalEngagement = scenes.reduce((a, s) => a + s.engagement, 0);

  // 5) Anchors: Day 0 / Peak / Latest
  const dated = allSignals
    .filter((i) => i.published_at && !Number.isNaN(Date.parse(i.published_at)))
    .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at));
  const anchorOf = (i, windowLabel) => (i ? { published_at: i.published_at, source: i.source, title: i.title, url: i.url, window: windowLabel || null } : null);
  const windowOfTime = (iso) => {
    const t = Date.parse(iso);
    const w = windows.find((w, i) => t >= w.start_ms && (i === lastIdx ? t <= w.end_ms : t < w.end_ms));
    return w ? w.label : null;
  };
  const first = dated[0] || null;
  const last = dated[dated.length - 1] || null;
  const peakScene = [...scenes].sort((a, b) => (b.engagement - a.engagement) || (b.count - a.count))[0] || null;

  const anchors = {
    day0: anchorOf(first, first ? windowOfTime(first.published_at) : null),
    peak: peakScene && peakScene.count > 0
      ? { window: peakScene.window, count: peakScene.count, engagement: peakScene.engagement, mood: peakScene.mood.dominant_mood, mood_label_zh: peakScene.mood.label_zh }
      : null,
    latest: anchorOf(last, last ? windowOfTime(last.published_at) : null),
  };

  // 6) Inflections: mood shifts & volume/engagement spikes vs the previous window
  const inflections = [];
  for (let i = 1; i < scenes.length; i++) {
    const cur = scenes[i];
    const prev = scenes[i - 1];
    if (cur.count === 0) continue;
    const shift = cur.mood_shift;
    if (shift?.changed) {
      inflections.push({
        window: cur.window,
        index: cur.index,
        reason: 'mood_shift',
        detail: `风向从「${prev.mood.label_zh}」转为「${cur.mood.label_zh}」`,
        from: shift.from,
        to: shift.to,
      });
    }
    if (prev.engagement > 0 && cur.engagement >= prev.engagement * 2 && cur.count >= 2) {
      inflections.push({
        window: cur.window,
        index: cur.index,
        reason: 'engagement_spike',
        detail: `互动量从 ${prev.engagement} 升至 ${cur.engagement}（${(cur.engagement / prev.engagement).toFixed(1)}x）`,
      });
    } else if (prev.count >= 1 && cur.count >= Math.max(2, prev.count * 2)) {
      inflections.push({
        window: cur.window,
        index: cur.index,
        reason: 'volume_spike',
        detail: `信号量从 ${prev.count} 条升至 ${cur.count} 条`,
      });
    }
  }

  const summary_zh = `原生时间序列：${days} 天切成 ${windows.length} 个时间窗口（每窗独立时间截断检索）；峰值窗口 ${anchors.peak?.window || '—'}（${anchors.peak?.count ?? 0} 条 · ${anchors.peak?.mood_label_zh || '—'}）；风向转折/量级突变 ${inflections.length} 次${anchors.day0 ? `；Day 0 = ${anchors.day0.published_at} [${anchors.day0.source}] ${clipText(String(anchors.day0.title || ''), 80)}` : ''}。`;

  // Persist to World Ledger (so later `wind compile --strict` can verify receipts)
  if (!opts.noLedger) {
    try {
      const ledger = await openLedger();
      if (ledger) {
        ledger.upsertSignals(allSignals.slice(0, 200));
        ledger.close();
      }
    } catch {}
  }

  const report = {
    schema: 'wind.timeline.v1',
    query: q,
    slug: slugify(q),
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    since: `${days}d`,
    days,
    from: useRange ? new Date(fromMs).toISOString() : windows[0].start_iso,
    to: new Date(nowMs).toISOString(),
    window_count: windows.length,
    total_signals: allSignals.length,
    total_engagement: totalEngagement,
    native: true,
    truncation: {
      per_window: githubPerWindow ? ['hn', 'github', 'x'] : ['hn', 'x'],
      range_then_bucketed: githubPerWindow ? ['arxiv'] : ['github', 'arxiv'],
      bucketed_by_published_at: ['reddit', 'web', 'wechat', 'xhs', 'openreview'],
      clauses: {
        hn: 'numericFilters=created_at_i>start,created_at_i<end',
        github: 'created:YYYY-MM-DD..YYYY-MM-DD',
        x: 'since:YYYY-MM-DD until:YYYY-MM-DD',
        arxiv: 'submittedDate:[YYYYMMDDHHMM TO YYYYMMDDHHMM]',
      },
    },
    summary_zh,
    anchors,
    inflections,
    windows: scenes,
    undated_count: undated.length,
    undated_signals: undated.slice(0, 10).map(compactSignal),
    before_window_count: beforeWindow,
  };
  report.markdown = compileTimelineMarkdown(report);
  return report;
}

/**
 * Compact form embedded into `wind research` output.
 */
export function compactTimeline(report) {
  if (!report) return null;
  return {
    schema: report.schema,
    since: report.since,
    days: report.days,
    window_count: report.window_count,
    total_signals: report.total_signals,
    native: true,
    truncation: report.truncation,
    summary_zh: report.summary_zh,
    anchors: report.anchors,
    inflections: report.inflections,
    windows: (report.windows || []).map((w) => ({
      window: w.window,
      start: w.start,
      end: w.end,
      count: w.count,
      engagement: w.engagement,
      mood: {
        dominant_mood: w.mood.dominant_mood,
        label_zh: w.mood.label_zh,
        label_en: w.mood.label_en,
        controversy_index: w.mood.controversy_index,
      },
      scene_summary_zh: w.scene_summary_zh,
      top_voices: (w.top_voices || []).slice(0, 3),
      top_signals: (w.top_signals || []).slice(0, 3),
      quotes: (w.quotes || []).slice(0, 2),
      mood_shift: w.mood_shift,
    })),
    undated_count: report.undated_count,
  };
}

/**
 * Every URL referenced by a native timeline payload (signals, top_signals, receipts, quotes).
 */
export function extractTimelineUrls(payload) {
  const urls = [];
  const push = (u) => { if (typeof u === 'string' && /^https?:\/\//i.test(u)) urls.push(u); };
  const data = payload && typeof payload === 'object' ? payload : {};
  const windows = Array.isArray(data.windows) ? data.windows : [];
  for (const w of windows) {
    if (!w || typeof w !== 'object') continue;
    for (const key of ['signals', 'top_signals']) {
      for (const it of Array.isArray(w[key]) ? w[key] : []) {
        if (it && typeof it === 'object') { push(it.url); push(it.discussion_url); }
      }
    }
    for (const u of Array.isArray(w.receipts) ? w.receipts : []) push(u);
    for (const qq of Array.isArray(w.quotes) ? w.quotes : []) { if (qq && typeof qq === 'object') push(qq.url); }
  }
  for (const key of ['undated_signals']) {
    for (const it of Array.isArray(data[key]) ? data[key] : []) { if (it && typeof it === 'object') push(it.url); }
  }
  for (const a of [data.anchors?.day0, data.anchors?.latest]) { if (a) push(a.url); }
  return [...new Set(urls)];
}

/**
 * Native Chronicle beats derived from timeline windows (scene-preserving, NOT a flat date sort).
 * Each beat carries: time, source, event, note, mood, mood_label, controversy_index,
 * quote, url, voices, receipts, window.
 */
export function timelineToChronicleBeats(report, { maxBeats = 12, minCount = 1 } = {}) {
  const windows = Array.isArray(report?.windows) ? report.windows : [];
  const beats = [];
  for (const w of windows) {
    if (!w || w.count < minCount) continue;
    const lead = w.top_signals?.[0] || null;
    const quote = w.quotes?.[0] || null;
    const source = lead?.source || (Object.keys(w.source_counts || {})[0]) || 'timeline';
    const eventBits = (w.top_signals || []).slice(0, 3).map((s) => `${s.title}${s.url ? ` (${s.url})` : ''}`);
    beats.push({
      time: w.start.slice(0, 10),
      window: w.window,
      source,
      event: eventBits.length ? `[${w.window}] ${eventBits.join('；')}` : `[${w.window}] ${w.count} 条信号`,
      note: w.scene_summary_zh,
      mood: w.mood.dominant_mood,
      mood_label: w.mood.label_zh,
      controversy_index: w.mood.controversy_index,
      quote: quote ? { text: quote.quote, url: quote.url, author: quote.author, source: quote.source, mood: quote.mood } : null,
      url: lead?.url || null,
      voices: (w.top_voices || []).slice(0, 4).map((v) => v.author),
      receipts: w.receipts || [],
      count: w.count,
      engagement: w.engagement,
    });
  }
  return beats.slice(-maxBeats);
}

/**
 * Compile the agent-mountable Native Timeline Markdown (`timeline.wind.md`).
 */
export function compileTimelineMarkdown(report) {
  const r = report || {};
  const lines = [];
  lines.push('---');
  lines.push('schema: wind.timeline-pack.v1');
  lines.push(`topic: ${r.query || ''}`);
  lines.push(`since: ${r.since || `${r.days || 30}d`}`);
  lines.push(`windows: ${r.window_count || 0}`);
  lines.push(`signals: ${r.total_signals || 0}`);
  lines.push(`native: true`);
  lines.push(`generated_at: ${r.generated_at || new Date().toISOString()}`);
  lines.push('---');
  lines.push('');
  lines.push(`# WIND NATIVE TIMELINE :: ${r.query || ''} (last ${r.days || 30} days, time-truncated per window)`);
  lines.push('> Every window below is a native time-truncated query — its scene (mood, voices, signals) is reconstructed ONLY from what existed in that slice at that time.');
  lines.push('');
  lines.push(`**Summary:** ${r.summary_zh || ''}`);
  lines.push('');

  lines.push('## 1. ANCHORS');
  if (r.anchors?.day0) {
    lines.push(`- **Day 0:** \`${r.anchors.day0.published_at}\` [${r.anchors.day0.source}] ${r.anchors.day0.title} — ${r.anchors.day0.url || ''}`);
  }
  if (r.anchors?.peak) {
    lines.push(`- **Peak:** ${r.anchors.peak.window} · ${r.anchors.peak.count} signals · engagement ${r.anchors.peak.engagement} · 风向 ${r.anchors.peak.mood_label_zh}`);
  }
  if (r.anchors?.latest) {
    lines.push(`- **Latest:** \`${r.anchors.latest.published_at}\` [${r.anchors.latest.source}] ${r.anchors.latest.title} — ${r.anchors.latest.url || ''}`);
  }
  lines.push('');

  lines.push('## 2. INFLECTIONS');
  if (r.inflections?.length) {
    for (const inf of r.inflections) {
      lines.push(`- **${inf.window}** [${inf.reason}] ${inf.detail}`);
    }
  } else {
    lines.push('- (no mood shifts or volume spikes across windows)');
  }
  lines.push('');

  lines.push('## 3. WINDOW SCENES (oldest → newest)');
  for (const w of r.windows || []) {
    lines.push(`### ${w.window} · ${w.count} signals · 风向: ${w.mood.label_zh} (争议 ${w.mood.controversy_index}/100)`);
    lines.push(`- **Scene:** ${w.scene_summary_zh}`);
    if (w.top_voices?.length) {
      lines.push(`- **Voices:** ${w.top_voices.map(voiceLabel).join(' · ')}`);
    }
    if (w.mood_shift?.changed) {
      lines.push(`- **Shift:** 风向 ${w.mood_shift.from} → ${w.mood_shift.to} (争议 ${w.mood_shift.controversy_delta >= 0 ? '+' : ''}${w.mood_shift.controversy_delta})`);
    }
    for (const s of w.top_signals || []) {
      const dt = s.published_at ? String(s.published_at).slice(0, 10) : 'no-date';
      lines.push(`- \`${dt}\` [${s.source}/${s.kind || 'item'}] ${s.title} — ${s.url || ''}`);
      if (s.snippet) lines.push(`  - ${clipText(s.snippet, 220)}`);
    }
    for (const qq of (w.quotes || []).slice(0, 2)) {
      lines.push(`- 💬 "${clipText(qq.quote, 200)}" — ${qq.author || 'anon'} (${qq.source || 'web'}) ${qq.url || ''}`);
    }
    lines.push('');
  }
  lines.push('<!-- Generated by Wind.ai `wind timeline` · native time-truncated chronicle -->');
  return lines.join('\n');
}

export function saveTimeline(report, { outDir = null } = {}) {
  const dir = outDir ? path.resolve(outDir) : path.join(ensureWindHome(), 'timelines');
  fs.mkdirSync(dir, { recursive: true });
  const slug = report.slug || slugify(report.query || 'timeline');
  const mdPath = path.join(dir, `${slug}-timeline.wind.md`);
  const jsonPath = path.join(dir, `${slug}-timeline.json`);
  fs.writeFileSync(mdPath, (report.markdown || compileTimelineMarkdown(report)) + '\n', 'utf8');
  const { markdown, ...rest } = report;
  fs.writeFileSync(jsonPath, JSON.stringify(rest, null, 2) + '\n', 'utf8');
  return { mdPath, jsonPath, slug };
}
