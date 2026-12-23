/**
 * Federated Sweep Orchestrator (`src/sweep.mjs`) — Wind v2.0
 *
 * Runs parallel live probes across public APIs (HN, GitHub, ArXiv, OpenReview, Reddit, Web),
 * optional social APIs (X, Xiaohongshu & Weibo via TikHub), local browsing memory, and optional
 * Wind Cloud Gateway (`WIND_API_URL`).
 *
 * v2.0 Superpowers:
 *   - `--deep` mode automatically drills into top HN discussion trees, top GitHub Issues,
 *     and top 2 high-signal web articles (via `src/thread.mjs` & `src/providers/web.mjs`)
 *   - Automatically computes `sentiment_pulse` (bilingual mood/fear/skepticism/polarization engine)
 *   - Persists every sweep automatically into the local SQLite FTS5 World Ledger (`src/ledger.mjs`)
 */

import * as hn from './providers/hn.mjs';
import * as github from './providers/github.mjs';
import * as arxiv from './providers/arxiv.mjs';
import * as openreview from './providers/openreview.mjs';
import * as reddit from './providers/reddit.mjs';
import * as x from './providers/x.mjs';
import * as xhs from './providers/xhs.mjs';
import * as wechat from './providers/wechat-mp.mjs';
import * as web from './providers/web.mjs';
import * as local from './providers/local.mjs';
import { fetchThread } from './thread.mjs';
import { analyzeSentimentPulse } from './sentiment.mjs';
import { openLedger } from './ledger.mjs';
import { fetchJson, getSetting, slugify, isExactTokenQuery, queryRelevance } from './utils.mjs';

export const PROVIDERS = {
  hn,
  github,
  arxiv,
  openreview,
  reddit,
  x,
  xhs,
  wechat,
  web,
  local,
};

export const DEFAULT_SOURCES = ['hn', 'github', 'arxiv', 'openreview', 'reddit', 'local', 'x', 'xhs', 'wechat', 'web'];

/**
 * Normalize URLs for cross-provider deduplication (strip utm_*, trailing slash, twitter->x).
 */
export function canonicalUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if (u.hostname === 'twitter.com' || u.hostname === 'mobile.twitter.com') {
      u.hostname = 'x.com';
    }
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|ref|s|t|spm|from|source)$/i.test(k)) {
        u.searchParams.delete(k);
      }
    }
    return `${u.hostname}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return String(rawUrl).toLowerCase().trim();
  }
}

/**
 * Multi-factor signal ranking:
 *   score = relevance (0..1) * 0.45
 *         + recency (exp decay) * 0.25
 *         + engagement (log-normalized) * 0.15
 *         + signal_role_weight (primary & pushback boosted) * 0.15
 */
export function scoreSignal(item, query, nowMs = Date.now()) {
  // Relevance: exact token boundaries for single-token queries ("Hypit" must not match
  // "hypothesis"); substring matching for multi-word / CJK queries. See utils.queryRelevance.
  const rel = queryRelevance(item, query);

  let recency = 0.35;
  if (item.published_at) {
    const ageHours = Math.max(0, (nowMs - Date.parse(item.published_at)) / 3_600_000);
    recency = Math.exp(-ageHours / 240);
  }

  const m = item.metrics || {};
  const rawEng =
    (Number(m.points) || 0) +
    (Number(m.comments) || 0) * 2 +
    (Number(m.stars) || 0) * 0.5 +
    (Number(m.likes) || 0) +
    (Number(m.quotes) || 0) * 3 +
    (Number(m.citations) || 0) * 0.25 +
    (Number(m.score) || 0);
  const engagement = Math.min(1, Math.log1p(Math.max(0, rawEng)) / Math.log1p(500));

  const roleWeights = {
    comment_pushback: 1.0,
    code_artifact: 0.95,
    academic_primary: 0.95,
    primary_or_launch: 0.9,
    user_browsing_memory: 0.88,
    private_group_intel: 0.98,
    social_recommendation: 0.85,
    academic_prior_art: 0.8,
    web_context: 0.72,
  };
  const roleWeight = roleWeights[item.signal_role] ?? 0.65;

  const total = rel * 0.45 + recency * 0.25 + engagement * 0.15 + roleWeight * 0.15;
  return Number(total.toFixed(4));
}

/**
 * Deduplicate and rank signals while keeping source diversity (soft per-source cap).
 */
export function rankAndDedupeSignals(items, query, { maxPerSource = 10 } = {}) {
  const seen = new Map();
  for (const item of items) {
    const cUrl = canonicalUrl(item.url);
    const key = (cUrl && item.kind !== 'comment' && item.kind !== 'browsing_history')
      ? `url:${cUrl}`
      : `id:${item.source}:${item.id}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else if ((item.snippet || '').length > (existing.snippet || '').length) {
      seen.set(key, { ...existing, ...item, metrics: { ...existing.metrics, ...item.metrics } });
    }
  }

  const nowMs = Date.now();
  let scored = [...seen.values()].map((item) => ({
    ...item,
    wind_score: scoreSignal(item, query, nowMs),
  }));

  // Exact-token queries (short proper nouns / brands like "Hypit", handles, owner/repo):
  // drop items with zero real token hits — search backends fuzzy-match these to unrelated
  // words ("Hypit" → "hypothesis", "Riemann hypothesis"). Never applies to multi-word/CJK.
  if (isExactTokenQuery(query)) {
    const relevant = scored.filter((item) => queryRelevance(item, query) > 0);
    if (relevant.length > 0) scored = relevant;
  }

  scored.sort((a, b) => b.wind_score - a.wind_score);

  const counts = {};
  const balanced = [];
  const overflow = [];
  for (const item of scored) {
    const src = item.source || 'other';
    counts[src] = (counts[src] || 0) + 1;
    if (counts[src] <= maxPerSource) {
      balanced.push(item);
    } else {
      overflow.push(item);
    }
  }
  return [...balanced, ...overflow];
}

/**
 * Run a federated live sweep for `query`.
 */
export async function runSweep(query, opts = {}) {
  const startedAt = Date.now();
  const requested = opts.sources
    ? String(opts.sources).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_SOURCES;

  const limitPerSource = Number(opts.limit) || 8;
  const gatewayUrl = opts.gateway || getSetting('WIND_API_URL', 'windApiUrl');
  const gatewayKey = opts.apiKey || getSetting('WIND_API_KEY', 'windApiKey');

  const sourceStatus = {};
  const allItems = [];

  let gatewayPromise = null;
  if (gatewayUrl && !opts.localOnly) {
    const gwHeaders = { Accept: 'application/json' };
    if (gatewayKey) gwHeaders.Authorization = `Bearer ${gatewayKey}`;
    const url = `${gatewayUrl.replace(/\/$/, '')}/api/sweep?q=${encodeURIComponent(query)}&limit=${limitPerSource}` +
      (opts.since ? `&since=${encodeURIComponent(opts.since)}` : '');
    gatewayPromise = fetchJson(url, { headers: gwHeaders, timeoutMs: 14_000 })
      .then((res) => ({ ok: true, data: res }))
      .catch((err) => ({ ok: false, error: err.message }));
  }

  const tasks = requested.map(async (srcName) => {
    const mod = PROVIDERS[srcName];
    if (!mod) {
      sourceStatus[srcName] = { status: 'unknown_source', count: 0 };
      return;
    }
    if (typeof mod.isConfigured === 'function' && !mod.isConfigured()) {
      sourceStatus[srcName] = {
        status: 'unconfigured',
        count: 0,
        hint: srcName === 'x'
          ? 'Set TWITTERAPI_IO_KEY, SOCIALDATA_API_KEY, or WIND_API_URL for live X search'
          : srcName === 'xhs'
            ? 'Set TIKHUB_API_KEY or WIND_API_URL for live Xiaohongshu & Weibo search'
            : 'API key required',
      };
      return;
    }
    const t0 = Date.now();
    try {
      const items = await mod.search(query, {
        limit: limitPerSource,
        since: opts.since,
        hours: opts.hours,
        withComments: Boolean(opts.deep),
      });
      // When xhs/TikHub is enabled & deep mode is on, also sweep Weibo in parallel!
      if (srcName === 'xhs' && opts.deep && typeof mod.searchWeibo === 'function') {
        const wb = await mod.searchWeibo(query, { limit: 4 }).catch(() => []);
        items.push(...wb);
      }
      sourceStatus[srcName] = {
        status: 'ok',
        count: items.length,
        latency_ms: Date.now() - t0,
      };
      allItems.push(...items);
    } catch (err) {
      sourceStatus[srcName] = {
        status: 'error',
        count: 0,
        latency_ms: Date.now() - t0,
        error: err.message,
      };
    }
  });

  await Promise.all(tasks);

  if (gatewayPromise) {
    const gwRes = await gatewayPromise;
    if (gwRes.ok && Array.isArray(gwRes.data?.items)) {
      const gwItems = gwRes.data.items;
      sourceStatus.gateway = { status: 'ok', count: gwItems.length, url: gatewayUrl };
      allItems.push(...gwItems);
    } else {
      sourceStatus.gateway = { status: 'error', count: 0, error: gwRes.error || 'empty response' };
    }
  }

  let ranked = rankAndDedupeSignals(allItems, query, { maxPerSource: Math.max(limitPerSource, 8) });

  // Deep mode: automatically drill into top HN threads, GitHub issues, OpenReview forums, and web articles!
  const deepThreads = [];
  const deepPages = [];
  if (opts.deep && ranked.length > 0) {
    const threadTargets = [];
    for (const item of ranked) {
      if (threadTargets.length >= 3) break;
      if (item.source === 'hn' && item.discussion_url && !threadTargets.includes(item.discussion_url)) {
        threadTargets.push(item.discussion_url);
      } else if (item.source === 'github' && (item.kind === 'issue' || item.kind === 'pr') && item.url && !threadTargets.includes(item.url)) {
        threadTargets.push(item.url);
      } else if (item.source === 'openreview' && item.url && !threadTargets.includes(item.url)) {
        threadTargets.push(item.url);
      }
    }

    const webTargets = ranked
      .filter((i) => (i.source === 'web' || i.source === 'zhihu') && i.url && /^https?:\/\//i.test(i.url) && !i.url.includes('baidu.com/link'))
      .slice(0, 2)
      .map((i) => i.url);

    const [threadRes, pageRes] = await Promise.all([
      Promise.allSettled(threadTargets.map((u) => fetchThread(u, { limit: 12 }))),
      Promise.allSettled(webTargets.map((u) => web.readUrl(u))),
    ]);

    for (const r of threadRes) {
      if (r.status === 'fulfilled' && r.value) {
        deepThreads.push({
          source: r.value.source,
          title: r.value.title,
          url: r.value.url,
          total_comments: r.value.total_comments,
          sentiment_pulse: r.value.sentiment_pulse,
          top_comments: (r.value.comments || []).slice(0, 8),
        });
        for (const c of (r.value.comments || []).slice(0, 10)) {
          allItems.push(c);
        }
      }
    }
    for (const r of pageRes) {
      if (r.status === 'fulfilled' && r.value && r.value.kind === 'page_read') {
        deepPages.push({
          title: r.value.title,
          url: r.value.url,
          chars: r.value.metrics?.chars || 0,
          excerpt: (r.value.full_text || r.value.snippet || '').slice(0, 2200),
        });
      }
    }

    ranked = rankAndDedupeSignals(allItems, query, { maxPerSource: Math.max(limitPerSource + 4, 12) });
  }

  const sentimentPulse = analyzeSentimentPulse(ranked);
  const hop2Seeds = extractSecondHopSeeds(ranked, query);

  // Persist into World Ledger (non-fatal)
  if (!opts.noLedger) {
    try {
      const ledger = await openLedger();
      if (ledger) {
        ledger.upsertSignals(ranked.slice(0, 40));
        ledger.close();
      }
    } catch {}
  }

  return {
    schema: 'wind.sweep.v2',
    query,
    slug: slugify(query),
    deep: Boolean(opts.deep),
    swept_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    total_items: ranked.length,
    sources: sourceStatus,
    sentiment_pulse: sentimentPulse,
    signal_breakdown: {
      primary_or_launch: ranked.filter((i) => i.signal_role === 'primary_or_launch' || i.signal_role === 'code_artifact' || i.signal_role === 'academic_primary').length,
      comment_pushback: ranked.filter((i) => i.signal_role === 'comment_pushback').length,
      user_browsing_memory: ranked.filter((i) => i.signal_role === 'user_browsing_memory' || i.signal_role === 'private_group_intel').length,
    },
    hop2_seeds: hop2Seeds,
    deep_threads: deepThreads,
    deep_pages: deepPages,
    items: ranked,
  };
}

/**
 * Identify high-value follow-up targets from Hop 1 results (GitHub repos, ArXiv IDs, @handles).
 */
function extractSecondHopSeeds(items, originalQuery) {
  const repos = new Set();
  const arxivIds = new Set();
  const handles = new Set();
  const qLower = originalQuery.toLowerCase();

  for (const item of items) {
    const text = `${item.title || ''} ${item.snippet || ''} ${item.url || ''}`;
    for (const m of text.matchAll(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi)) {
      const repo = m[1].replace(/\.git$|\/$/, '');
      if (!repo.includes('/issues') && !repo.includes('/pull')) repos.add(repo);
    }
    for (const m of text.matchAll(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/gi)) {
      arxivIds.add(m[1]);
    }
    for (const m of text.matchAll(/(?:^|[\s(])@([A-Za-z0-9_]{3,20})\b/g)) {
      const h = m[1];
      if (h.toLowerCase() !== qLower) handles.add(`@${h}`);
    }
  }

  return {
    github_repos: [...repos].slice(0, 6),
    arxiv_ids: [...arxivIds].slice(0, 6),
    handles: [...handles].slice(0, 8),
  };
}
