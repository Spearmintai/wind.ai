/**
 * Reddit live provider via public JSON search endpoint (zero auth).
 * Captures community reactions, r/MachineLearning, r/LocalLLaMA, r/programming skepticism.
 */

import { fetchJson, toIsoTime, clipText, parseSinceSeconds } from '../utils.mjs';

export const name = 'reddit';
export const label = 'Reddit (Community Skepticism & Threads)';
export const requiresAuth = false;

// Reddit blocks non-browser user agents on the public JSON endpoints (403), so use a
// browser-like UA — the same one the web reader uses — plus raw_json=1.
const REDDIT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Map a Wind `--since` window to Reddit's `t=` range. No `since` → `all`
 * (the old `month` default returned 0 items for anything older than 30 days).
 */
export function redditTimeRange(since) {
  const secs = parseSinceSeconds(since);
  if (secs === null) return 'all';
  if (secs <= 86400) return 'day';
  if (secs <= 7 * 86400) return 'week';
  if (secs <= 31 * 86400) return 'month';
  if (secs <= 366 * 86400) return 'year';
  return 'all';
}

export function buildRedditSearchUrls(query, { limit = 8, sort, since } = {}) {
  const enc = encodeURIComponent(query);
  const t = redditTimeRange(since);
  const s = sort || (since ? 'new' : 'relevance');
  const qs = `q=${enc}&sort=${s}&t=${t}&limit=${limit}&type=link&raw_json=1`;
  return [
    `https://www.reddit.com/search.json?${qs}`,
    `https://old.reddit.com/search.json?${qs}`,
    `https://api.reddit.com/search?${qs}`,
  ];
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const enc = encodeURIComponent(query);
  const headers = {
    'User-Agent': REDDIT_UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  // Public reddit JSON rate-limits (HTTP 429/403) aggressively. Try the canonical
  // endpoint, then the old.reddit mirror, then api.reddit.com, and finally degrade
  // silently to [] so a rate-limited Reddit never throws or pollutes the sweep output.
  let data = null;
  for (const url of buildRedditSearchUrls(query, { limit, sort: opts.sort, since: opts.since })) {
    try {
      const res = await fetchJson(url, { timeoutMs: 4500, headers });
      if (res && res.data && Array.isArray(res.data.children)) {
        data = res;
        break;
      }
    } catch {
      // Rate-limited / blocked → try the next mirror, then return [] gracefully.
    }
  }
  if (!data) {
    // Last resort: minimal query without sort/t (some mirrors 400 on qualifiers)
    try {
      const res = await fetchJson(`https://www.reddit.com/search.json?q=${enc}&limit=${limit}&raw_json=1`, { timeoutMs: 4500, headers });
      if (res && res.data && Array.isArray(res.data.children)) data = res;
    } catch {
      // degrade to []
    }
  }

  const children = data?.data?.children || [];
  return children.map((c) => {
    const p = c.data || {};
    return {
      source: 'reddit',
      kind: 'post',
      id: `reddit-${p.id}`,
      title: p.title || '(untitled)',
      author: p.author ? `u/${p.author}` : 'unknown',
      published_at: toIsoTime(p.created_utc),
      url: p.permalink ? `https://www.reddit.com${p.permalink}` : p.url,
      snippet: clipText(p.selftext || `r/${p.subreddit} · ${p.score ?? 0} upvotes · ${p.num_comments ?? 0} comments`, 500),
      metrics: {
        subreddit: p.subreddit,
        score: p.score ?? 0,
        upvote_ratio: p.upvote_ratio ?? null,
        comments: p.num_comments ?? 0,
      },
      signal_role: 'comment_pushback',
    };
  });
}
