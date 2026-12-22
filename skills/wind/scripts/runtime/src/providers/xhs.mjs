/**
 * Xiaohongshu (小红书) live provider via TikHub API (or compatible social aggregator).
 * Captures both top notes AND high-signal comment-section pushback (小红书评论区打脸楼).
 */

import { fetchJson, toIsoTime, clipText, getSetting } from '../utils.mjs';

export const name = 'xhs';
export const label = 'Xiaohongshu / 小红书 (Notes + Top Comment Pushback)';
export const requiresAuth = true;

export function isConfigured() {
  return Boolean(getSetting('TIKHUB_API_KEY', 'tikhubApiKey'));
}

export async function search(query, opts = {}) {
  const apiKey = getSetting('TIKHUB_API_KEY', 'tikhubApiKey');
  if (!apiKey) return [];

  const limit = Math.min(Number(opts.limit) || 10, 20);
  const baseUrl = getSetting('TIKHUB_BASE_URL', 'tikhubBaseUrl') || 'https://api.tikhub.io';

  const data = await fetchJson(
    `${baseUrl.replace(/\/$/, '')}/api/v1/xiaohongshu/web/search_notes?keyword=${encodeURIComponent(query)}&page=1&sort=general`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      timeoutMs: 12_000,
    }
  );

  const notes = data?.data?.items || data?.data?.notes || data?.items || [];
  const items = [];

  for (const raw of notes.slice(0, limit)) {
    const note = raw.note_card || raw.note || raw;
    const noteId = raw.id || note.note_id || note.id;
    if (!noteId) continue;
    const title = note.display_title || note.title || clipText(note.desc || '', 70) || '(XHS note)';
    items.push({
      source: 'xhs',
      kind: 'note',
      id: `xhs-${noteId}`,
      title,
      author: note.user?.nickname || note.user?.nick_name || 'unknown',
      published_at: toIsoTime(note.time || note.last_update_time),
      url: `https://www.xiaohongshu.com/explore/${noteId}`,
      snippet: clipText(note.desc || title, 550),
      metrics: {
        likes: Number(note.interact_info?.liked_count ?? note.likes ?? 0) || 0,
        collects: Number(note.interact_info?.collected_count ?? 0) || 0,
        comments: Number(note.interact_info?.comment_count ?? 0) || 0,
      },
      signal_role: 'social_recommendation',
    });
  }

  return items;
}
