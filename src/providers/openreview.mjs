/**
 * OpenReview API v2 Provider (`src/providers/openreview.mjs`) — Zero API keys required.
 * Fetches peer-reviewed submissions AND official reviewer scores, strengths, and weaknesses!
 */

import { fetchJson, toIsoTime, clipText } from '../utils.mjs';

export const name = 'openreview';
export const label = 'OpenReview (Peer-Review Submissions & Reviewer Critiques)';
export const requiresAuth = false;

function readField(content, key) {
  const v = content?.[key];
  if (v && typeof v === 'object' && 'value' in v) return v.value;
  return v ?? '';
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 6, 15);
  const enc = encodeURIComponent(query);
  const data = await fetchJson(
    `https://api2.openreview.net/notes/search?term=${enc}&limit=${limit}&source=forum`,
    { timeoutMs: 8000 }
  );

  const notes = Array.isArray(data?.notes) ? data.notes : [];
  return notes.slice(0, limit).map((n) => {
    const c = n.content || {};
    const title = String(readField(c, 'title') || '(untitled OpenReview submission)');
    const abstract = String(readField(c, 'abstract') || '');
    const authors = readField(c, 'authors');
    const venue = String(readField(c, 'venue') || n.invitation || '');
    const forumId = n.forum || n.id;
    return {
      source: 'openreview',
      kind: 'paper',
      id: `or-${forumId}`,
      title: clipText(title, 160),
      author: Array.isArray(authors) ? authors.slice(0, 5).join(', ') : String(authors || 'anonymous'),
      published_at: toIsoTime(n.pdate || n.cdate || n.tcdate),
      url: `https://openreview.net/forum?id=${forumId}`,
      snippet: clipText(abstract || venue, 550),
      metrics: {
        forum_id: forumId,
        venue: clipText(venue, 80),
      },
      signal_role: 'academic_primary',
    };
  });
}

/**
 * Pull Official Peer Reviews (ratings, confidence, weaknesses, strengths) for an OpenReview forum ID.
 */
export async function fetchForumReviews(forumId, { limit = 15 } = {}) {
  const id = String(forumId || '').replace(/^.*id=/i, '').replace(/&.*$/, '').trim();
  if (!id) throw new Error('Invalid OpenReview forum ID');

  const data = await fetchJson(
    `https://api2.openreview.net/notes?forum=${encodeURIComponent(id)}&limit=40`,
    { timeoutMs: 9000 }
  );
  const notes = Array.isArray(data?.notes) ? data.notes : [];
  const root = notes.find((n) => n.id === id) || notes[0];
  const rootTitle = root ? String(readField(root.content, 'title') || id) : id;

  const reviews = [];
  for (const n of notes) {
    if (n.id === id) continue;
    const inv = (Array.isArray(n.invitations) ? n.invitations.join(' ') : String(n.invitation || '')).toLowerCase();
    const c = n.content || {};
    const rating = readField(c, 'rating') || readField(c, 'recommendation') || readField(c, 'decision') || '';
    const confidence = readField(c, 'confidence') || '';
    const weaknesses = readField(c, 'weaknesses') || readField(c, 'cons') || '';
    const strengths = readField(c, 'strengths') || readField(c, 'pros') || '';
    const comment = readField(c, 'comment') || readField(c, 'summary') || readField(c, 'review') || '';
    const body = [
      rating ? `[Rating: ${rating}]` : '',
      confidence ? `[Confidence: ${confidence}]` : '',
      weaknesses ? `Weaknesses: ${weaknesses}` : '',
      strengths ? `Strengths: ${strengths}` : '',
      (!weaknesses && comment) ? comment : '',
    ].filter(Boolean).join(' ');

    if (!body.trim()) continue;
    reviews.push({
      source: 'openreview',
      kind: inv.includes('review') ? 'review' : 'comment',
      id: `or-note-${n.id}`,
      title: `${inv.includes('review') ? 'Official Review' : 'Comment'} on ${clipText(rootTitle, 80)}`,
      author: Array.isArray(n.signatures) ? n.signatures[0] : 'reviewer',
      published_at: toIsoTime(n.cdate || n.tcdate),
      url: `https://openreview.net/forum?id=${id}&noteId=${n.id}`,
      snippet: clipText(body, 750),
      metrics: { rating: String(rating), confidence: String(confidence) },
      signal_role: 'comment_pushback',
    });
    if (reviews.length >= limit) break;
  }

  return {
    source: 'openreview',
    forum_id: id,
    title: rootTitle,
    url: `https://openreview.net/forum?id=${id}`,
    total_notes: notes.length,
    comments: reviews,
  };
}
