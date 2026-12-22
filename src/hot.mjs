/**
 * `wind hot` — Live Drama & Controversy Radar
 *
 * Scans live high-tension tech/AI sources RIGHT NOW (zero API keys):
 *  1) HackerNews controversial / high-velocity threads (comment-to-point ratio + velocity)
 *  2) GitHub fast-rising newly created repos in the last N hours
 *  3) Fresh ArXiv CS.AI / CS.LG / CS.CL / CS.RO papers
 *  4) Zhihu / Chinese AI hot discussions via zero-key Bing/Baidu search
 *
 * Ranks and surfaces the Top N hottest, most-debated topics with ready-to-run
 * `wind sweep` follow-up commands so you beat every secondary blog by hours.
 */

import { fetchJson, toIsoTime, clipText, getSetting } from './utils.mjs';
import { fetchRecentAiPapers } from './providers/arxiv.mjs';
import * as web from './providers/web.mjs';
import * as xhs from './providers/xhs.mjs';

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
 * Score controversy & heat for an HN story:
 * High comment-to-point ratio (people arguing!) + fresh velocity = top drama.
 */
export function scoreHnControversy(points, comments, ageHours) {
  const p = Math.max(1, Number(points) || 0);
  const c = Math.max(0, Number(comments) || 0);
  const ratio = c / p; // > 0.8 means heavy debate/controversy
  const volume = Math.log1p(p + c * 2);
  const freshness = Math.exp(-Math.max(0, ageHours) / 36);
  return Number(((volume * (1 + Math.min(ratio, 2.5))) * freshness).toFixed(3));
}

async function fetchHnHot(hours = 24, limit = 12) {
  const sinceEpoch = Math.floor(Date.now() / 1000) - hours * 3600;
  const data = await fetchJson(
    `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=created_at_i>${sinceEpoch},num_comments>15&hitsPerPage=${limit}`,
    { timeoutMs: 8000 }
  );
  const nowMs = Date.now();
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return hits.map((h) => {
    const published = toIsoTime(h.created_at_i || h.created_at);
    const ageH = published ? Math.max(0.2, (nowMs - Date.parse(published)) / 3_600_000) : hours;
    const points = h.points ?? 0;
    const comments = h.num_comments ?? 0;
    const ratio = Number((comments / Math.max(1, points)).toFixed(2));
    return {
      source: 'hn',
      category: ratio >= 0.75 ? 'HN CONTROVERSY' : 'HN VELOCITY',
      title: h.title || '(untitled)',
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      published_at: published,
      why_hot: `${points} pts · ${comments} comments (ratio ${ratio}x${ratio >= 0.75 ? ' — active debate' : ''})`,
      heat_score: scoreHnControversy(points, comments, ageH),
      suggested_query: (h.title || '').replace(/^(Show HN|Ask HN|Launch HN):\s*/i, '').slice(0, 64),
      metrics: { points, comments, controversy_ratio: ratio },
    };
  });
}

async function fetchGithubRising(hours = 24, limit = 6) {
  // Look back at least 72h for repo creation so daily star velocity spikes show up cleanly
  const lookbackDays = Math.max(3, Math.ceil(hours / 24));
  const sinceDate = new Date(Date.now() - lookbackDays * 86_400_000).toISOString().slice(0, 10);
  const data = await fetchJson(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`created:>=${sinceDate} stars:>=30`)}&sort=stars&order=desc&per_page=${limit}`,
    { headers: ghHeaders(), timeoutMs: 8000 }
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map((r) => {
    const ageH = Math.max(1, (Date.now() - Date.parse(r.created_at)) / 3_600_000);
    const starsPerHour = Number(((r.stargazers_count || 0) / ageH).toFixed(1));
    return {
      source: 'github',
      category: 'GITHUB SURGE',
      title: `${r.full_name} — ${clipText(r.description || '(no description)', 90)}`,
      url: r.html_url,
      discussion_url: `${r.html_url}/issues`,
      published_at: toIsoTime(r.created_at),
      why_hot: `★${r.stargazers_count} in ${Math.round(ageH)}h (${starsPerHour} ★/hr) · ${r.language || 'repo'}`,
      heat_score: Number((Math.log1p(r.stargazers_count || 0) * (1 + Math.min(starsPerHour / 10, 2))).toFixed(3)),
      suggested_query: r.full_name,
      metrics: { stars: r.stargazers_count || 0, forks: r.forks_count || 0, stars_per_hour: starsPerHour },
    };
  });
}

async function fetchZhihuHotTech(limit = 4) {
  const items = await web.search('AI 开源 模型 争议 知乎', { limit: limit + 2 });
  return items.slice(0, limit).map((it, idx) => ({
    source: it.source || 'zhihu',
    category: 'ZH TECH PULSE',
    title: it.title,
    url: it.url,
    discussion_url: it.url,
    published_at: it.published_at,
    why_hot: clipText(it.snippet || 'Domestic tech discussion trending on search', 110),
    heat_score: Number((5.2 - idx * 0.4).toFixed(3)),
    suggested_query: it.title.replace(/[-_—|].*$/, '').trim().slice(0, 40),
    metrics: it.metrics || {},
  }));
}

async function fetchArxivFresh(limit = 4) {
  const papers = await fetchRecentAiPapers(limit);
  return papers.map((p, idx) => ({
    source: 'arxiv',
    category: 'ARXIV FRESH',
    title: p.title,
    url: p.url,
    discussion_url: p.url,
    published_at: p.published_at,
    why_hot: `Fresh ${p.metrics?.categories?.[0] || 'cs.AI'} preprint · ${clipText(p.author, 50)}`,
    heat_score: Number((4.6 - idx * 0.3).toFixed(3)),
    suggested_query: p.metrics?.arxiv_id || p.title.slice(0, 50),
    metrics: p.metrics || {},
  }));
}

/**
 * Run the Live Drama / Controversy Radar across all 4 zero-key sources in parallel.
 * Ensures cross-source representation in the Top N radar board.
 */
export async function runHot({ hours = 24, top = 5 } = {}) {
  const startedAt = Date.now();
  const [hnRes, ghRes, zhRes, axRes, wbRes] = await Promise.allSettled([
    fetchHnHot(hours, 12),
    fetchGithubRising(hours, 6),
    fetchZhihuHotTech(4),
    fetchArxivFresh(4),
    xhs.isConfigured() ? xhs.fetchWeiboHot({ limit: 6 }) : Promise.resolve([]),
  ]);

  const buckets = {
    hn: hnRes.status === 'fulfilled' ? hnRes.value : [],
    github: ghRes.status === 'fulfilled' ? ghRes.value : [],
    zh: zhRes.status === 'fulfilled' ? zhRes.value : [],
    arxiv: axRes.status === 'fulfilled' ? axRes.value : [],
    weibo: wbRes.status === 'fulfilled' ? wbRes.value : [],
  };

  const statuses = {
    hn: hnRes.status === 'fulfilled' ? { status: 'ok', count: buckets.hn.length } : { status: 'error', error: hnRes.reason?.message },
    github: ghRes.status === 'fulfilled' ? { status: 'ok', count: buckets.github.length } : { status: 'error', error: ghRes.reason?.message },
    zh: zhRes.status === 'fulfilled' ? { status: 'ok', count: buckets.zh.length } : { status: 'error', error: zhRes.reason?.message },
    arxiv: axRes.status === 'fulfilled' ? { status: 'ok', count: buckets.arxiv.length } : { status: 'error', error: axRes.reason?.message },
    weibo: xhs.isConfigured()
      ? (wbRes.status === 'fulfilled' ? { status: 'ok', count: buckets.weibo.length } : { status: 'error', error: wbRes.reason?.message })
      : { status: 'unconfigured', count: 0 },
  };

  for (const list of Object.values(buckets)) {
    list.sort((a, b) => b.heat_score - a.heat_score);
  }

  const picked = [];
  const seenUrls = new Set();
  const take = (arr, n) => {
    let taken = 0;
    for (const item of arr) {
      if (taken >= n) break;
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      picked.push(item);
      taken++;
    }
  };

  take(buckets.hn, 2);
  take(buckets.github, 1);
  if (buckets.weibo.length > 0) take(buckets.weibo, 1);
  take(buckets.zh, 1);
  take(buckets.arxiv, 1);

  const rest = [...buckets.hn, ...buckets.github, ...buckets.weibo, ...buckets.zh, ...buckets.arxiv]
    .filter((i) => !seenUrls.has(i.url))
    .sort((a, b) => b.heat_score - a.heat_score);

  while (picked.length < top && rest.length > 0) {
    picked.push(rest.shift());
  }

  const ranked = picked.slice(0, top).map((item, idx) => ({
    rank: idx + 1,
    ...item,
    next_command: `wind sweep "${item.suggested_query.replace(/"/g, '')}" --deep --pretty`,
  }));

  return {
    schema: 'wind.hot.v1',
    scanned_at: new Date().toISOString(),
    window_hours: hours,
    duration_ms: Date.now() - startedAt,
    sources: statuses,
    top: ranked,
  };
}
