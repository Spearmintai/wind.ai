/**
 * HackerNews live provider via Algolia HN Search API (zero auth, instant).
 * Fetches both stories (claims/launches) AND comments (pushback/receipts).
 */

import { fetchJson, toIsoTime, clipText, stripHtml, parseSinceSeconds } from '../utils.mjs';

export const name = 'hn';
export const label = 'HackerNews (Stories + Pushback Comments)';
export const requiresAuth = false;

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 10, 25);
  const sinceSec = parseSinceSeconds(opts.since);
  const numericFilter = sinceSec
    ? `&numericFilters=created_at_i>${Math.floor(Date.now() / 1000) - sinceSec}`
    : '';
  const enc = encodeURIComponent(query);

  const [storiesRes, commentsRes] = await Promise.allSettled([
    fetchJson(`https://hn.algolia.com/api/v1/search_by_date?query=${enc}&tags=story&hitsPerPage=${Math.ceil(limit / 2)}${numericFilter}`),
    fetchJson(`https://hn.algolia.com/api/v1/search?query=${enc}&tags=comment&hitsPerPage=${Math.ceil(limit / 2)}${numericFilter}`),
  ]);

  const items = [];

  if (storiesRes.status === 'fulfilled' && Array.isArray(storiesRes.value?.hits)) {
    for (const h of storiesRes.value.hits) {
      items.push({
        source: 'hn',
        kind: 'story',
        id: `hn-story-${h.objectID}`,
        title: h.title || '(untitled HN story)',
        author: h.author || 'unknown',
        published_at: toIsoTime(h.created_at_i || h.created_at),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        snippet: clipText(stripHtml(h.story_text || ''), 450) || `HN story with ${h.points ?? 0} points and ${h.num_comments ?? 0} comments.`,
        metrics: {
          points: h.points ?? 0,
          comments: h.num_comments ?? 0,
        },
        signal_role: 'primary_or_launch',
      });
    }
  }

  if (commentsRes.status === 'fulfilled' && Array.isArray(commentsRes.value?.hits)) {
    for (const h of commentsRes.value.hits) {
      const text = stripHtml(h.comment_text || '');
      if (!text) continue;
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
        metrics: {
          points: h.points ?? 0,
        },
        signal_role: 'comment_pushback',
      });
    }
  }

  return items.slice(0, limit);
}
