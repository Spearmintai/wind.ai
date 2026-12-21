/**
 * Reddit live provider via public JSON search endpoint (zero auth).
 * Captures community reactions, r/MachineLearning, r/LocalLLaMA, r/programming skepticism.
 */

import { fetchJson, toIsoTime, clipText, WIND_VERSION } from '../utils.mjs';

export const name = 'reddit';
export const label = 'Reddit (Community Skepticism & Threads)';
export const requiresAuth = false;

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const sort = opts.sort || 'new';
  const enc = encodeURIComponent(query);
  const timeRange = opts.since && /^[0-9]+h$/i.test(opts.since) ? 'day' : 'month';

  const data = await fetchJson(
    `https://www.reddit.com/search.json?q=${enc}&sort=${sort}&t=${timeRange}&limit=${limit}`,
    {
      timeoutMs: 4500,
      headers: {
        'User-Agent': `wind-ai/${WIND_VERSION} (live-research-skill; +https://wind.ai)`,
      },
    }
  );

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
