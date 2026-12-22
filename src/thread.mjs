/**
 * Deep Thread & Comment Tree Extractor (`src/thread.mjs`) — powers `wind thread` & `wind sweep --deep`.
 *
 * Automatically drills into the actual comment-section pushback across:
 *   - HackerNews (`news.ycombinator.com/item?id=...` or numeric ID or `hn:<id>`)
 *   - GitHub Issues & PRs (`github.com/owner/repo/issues/16` or `/pull/12`)
 *   - OpenReview Forums (`openreview.net/forum?id=...`)
 *   - X / Twitter Status (`x.com/user/status/...`) via TwitterAPI.io / SocialData
 *   - Xiaohongshu Notes (`xiaohongshu.com/explore/...`) via TikHub
 *   - Generic Web URLs via direct HTML / Jina reader fallback
 *
 * Every extracted thread automatically runs `analyzeSentimentPulse` so agents immediately
 * see whether the room is terrified, furious, skeptical, mocking, or polarized.
 */

import { fetchJson, stripHtml, clipText, toIsoTime, getSetting } from './utils.mjs';
import { analyzeSentimentPulse } from './sentiment.mjs';
import { fetchForumReviews } from './providers/openreview.mjs';
import { fetchTweetThread } from './providers/x.mjs';
import { fetchNoteComments } from './providers/xhs.mjs';
import { readUrl } from './providers/web.mjs';

function ghHeaders() {
  const token = getSetting('GITHUB_TOKEN', 'githubToken');
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchHnThread(itemId, { limit = 25 } = {}) {
  const data = await fetchJson(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(itemId)}`, {
    timeoutMs: 9000,
  });

  const comments = [];
  const walk = (nodes, depth = 0) => {
    if (!Array.isArray(nodes) || depth > 1) return;
    for (const n of nodes) {
      if (comments.length >= limit) break;
      const text = stripHtml(n.text || '');
      if (text && text !== '[dead]' && text !== '[flagged]') {
        comments.push({
          source: 'hn',
          kind: 'comment',
          id: `hn-c-${n.id}`,
          title: `HN ${depth === 0 ? 'Top Comment' : 'Reply'} by ${n.author || 'anon'}`,
          author: n.author || 'anon',
          published_at: toIsoTime(n.created_at_i || n.created_at),
          url: `https://news.ycombinator.com/item?id=${n.id}`,
          snippet: clipText(text, 700),
          metrics: { depth, points: n.points ?? 0 },
          signal_role: 'comment_pushback',
        });
      }
      if (depth === 0 && Array.isArray(n.children) && comments.length < limit) {
        walk(n.children.slice(0, 3), depth + 1);
      }
    }
  };

  walk(data.children || [], 0);

  return {
    schema: 'wind.thread.v1',
    source: 'hn',
    id: String(data.id || itemId),
    title: data.title || `HN Item #${itemId}`,
    author: data.author || 'unknown',
    published_at: toIsoTime(data.created_at_i || data.created_at),
    url: `https://news.ycombinator.com/item?id=${data.id || itemId}`,
    target_url: data.url || null,
    points: data.points ?? 0,
    total_comments: comments.length,
    comments,
    sentiment_pulse: analyzeSentimentPulse(comments),
  };
}

async function fetchGithubIssueThread(owner, repo, num, { limit = 25 } = {}) {
  const headers = ghHeaders();
  const [issue, rawComments] = await Promise.all([
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/issues/${num}`, { headers, timeoutMs: 8000 }),
    fetchJson(`https://api.github.com/repos/${owner}/${repo}/issues/${num}/comments?per_page=${Math.min(limit, 30)}`, {
      headers,
      timeoutMs: 8000,
    }).catch(() => []),
  ]);

  const comments = [];
  if (issue?.body) {
    comments.push({
      source: 'github',
      kind: 'issue_body',
      id: `gh-issue-body-${issue.id}`,
      title: `${owner}/${repo}#${num} (OP)`,
      author: issue.user?.login || 'unknown',
      published_at: toIsoTime(issue.created_at),
      url: issue.html_url,
      snippet: clipText(issue.body, 900),
      metrics: { reactions: issue.reactions?.total_count ?? 0 },
      signal_role: 'primary_or_launch',
    });
  }

  for (const c of (Array.isArray(rawComments) ? rawComments : []).slice(0, limit)) {
    comments.push({
      source: 'github',
      kind: 'comment',
      id: `gh-c-${c.id}`,
      title: `Comment by @${c.user?.login || 'unknown'} on ${owner}/${repo}#${num}`,
      author: c.user?.login || 'unknown',
      published_at: toIsoTime(c.created_at),
      url: c.html_url,
      snippet: clipText(c.body || '', 700),
      metrics: { reactions: c.reactions?.total_count ?? 0 },
      signal_role: 'comment_pushback',
    });
  }

  return {
    schema: 'wind.thread.v1',
    source: 'github',
    id: `${owner}/${repo}#${num}`,
    title: issue?.title || `${owner}/${repo}#${num}`,
    author: issue?.user?.login || 'unknown',
    published_at: toIsoTime(issue?.created_at),
    url: issue?.html_url || `https://github.com/${owner}/${repo}/issues/${num}`,
    state: issue?.state || null,
    total_comments: comments.length,
    comments,
    sentiment_pulse: analyzeSentimentPulse(comments),
  };
}

/**
 * Auto-detect target type and pull full comment thread + sentiment pulse.
 */
export async function fetchThread(target, opts = {}) {
  const raw = String(target || '').trim();
  const limit = Math.min(Number(opts.limit) || 20, 40);

  // 1. HackerNews URL or hn:12345 or bare digits
  const hnMatch =
    raw.match(/news\.ycombinator\.com\/item\?id=(\d+)/i) ||
    raw.match(/^hn:(\d+)$/i) ||
    raw.match(/^(\d{6,10})$/);
  if (hnMatch) {
    return fetchHnThread(hnMatch[1], { limit });
  }

  // 2. GitHub Issue or PR
  const ghMatch = raw.match(/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(?:issues|pull)\/(\d+)/i);
  if (ghMatch) {
    return fetchGithubIssueThread(ghMatch[1], ghMatch[2], ghMatch[3], { limit });
  }

  // 3. OpenReview Forum
  const orMatch = raw.match(/openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/i);
  if (orMatch) {
    const res = await fetchForumReviews(orMatch[1], { limit });
    return {
      schema: 'wind.thread.v1',
      ...res,
      sentiment_pulse: analyzeSentimentPulse(res.comments),
    };
  }

  // 4. X / Twitter Status
  const xMatch = raw.match(/(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/i);
  if (xMatch) {
    const res = await fetchTweetThread(xMatch[1], { limit });
    return {
      schema: 'wind.thread.v1',
      ...res,
      sentiment_pulse: analyzeSentimentPulse(res.comments),
    };
  }

  // 5. Xiaohongshu Note
  const xhsMatch = raw.match(/xiaohongshu\.com\/(?:explore|discovery\/item)\/([A-Za-z0-9]+)/i);
  if (xhsMatch) {
    const res = await fetchNoteComments(xhsMatch[1], { limit });
    return {
      schema: 'wind.thread.v1',
      ...res,
      sentiment_pulse: analyzeSentimentPulse(res.comments),
    };
  }

  // 6. Generic URL fallback
  if (/^https?:\/\//i.test(raw)) {
    const page = await readUrl(raw);
    return {
      schema: 'wind.thread.v1',
      source: 'web',
      title: page.title,
      url: raw,
      total_comments: 1,
      comments: [page],
      sentiment_pulse: analyzeSentimentPulse([page]),
    };
  }

  throw new Error(`Unsupported thread target: ${raw}. Pass an HN/GitHub/OpenReview/X/XHS URL or HN item ID.`);
}
