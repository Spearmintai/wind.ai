/**
 * TikHub CN Social Provider (`src/providers/xhs.mjs`):
 * Xiaohongshu (小红书 Notes + Top Comment Pushback) + Weibo (微博 Search & Hot Search Board).
 * Powered by a single TIKHUB_API_KEY (tikhub.io).
 */

import { fetchJson, toIsoTime, clipText, getSetting } from '../utils.mjs';

export const name = 'xhs';
export const label = 'Xiaohongshu & Weibo via TikHub (Notes, Comments & Hot Board)';
export const requiresAuth = true;

export function isConfigured() {
  return Boolean(getSetting('TIKHUB_API_KEY', 'tikhubApiKey'));
}

function tikhubConfig() {
  return {
    apiKey: getSetting('TIKHUB_API_KEY', 'tikhubApiKey'),
    baseUrl: (getSetting('TIKHUB_BASE_URL', 'tikhubBaseUrl') || 'https://api.tikhub.io').replace(/\/$/, ''),
  };
}

export async function fetchNoteComments(noteId, { limit = 20 } = {}) {
  const { apiKey, baseUrl } = tikhubConfig();
  const id = String(noteId || '').replace(/^.*explore\//i, '').replace(/[?#].*$/, '').trim();
  if (!apiKey) {
    return {
      source: 'xhs',
      note_id: id,
      url: `https://www.xiaohongshu.com/explore/${id}`,
      unconfigured: true,
      hint: 'Set TIKHUB_API_KEY to fetch Xiaohongshu comment sections.',
      comments: [],
    };
  }

  const data = await fetchJson(
    `${baseUrl}/api/v1/xiaohongshu/web/get_note_comments?note_id=${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, timeoutMs: 12_000 }
  );

  const rawComments = data?.data?.comments || data?.data?.data?.comments || data?.comments || [];
  const comments = rawComments.slice(0, limit).map((c, idx) => ({
    source: 'xhs',
    kind: 'comment',
    id: `xhs-c-${c.id || idx}`,
    title: `小红书评论 (${c.user_info?.nickname || '用户'})`,
    author: c.user_info?.nickname || 'xhs_user',
    published_at: toIsoTime(c.create_time),
    url: `https://www.xiaohongshu.com/explore/${id}`,
    snippet: clipText(c.content || '', 600),
    metrics: {
      likes: Number(c.like_count ?? 0) || 0,
      sub_comments: Number(c.sub_comment_count ?? 0) || 0,
      ip_location: c.ip_location || null,
    },
    signal_role: 'comment_pushback',
  }));

  return {
    source: 'xhs',
    note_id: id,
    url: `https://www.xiaohongshu.com/explore/${id}`,
    total_comments: comments.length,
    comments,
  };
}

export async function search(query, opts = {}) {
  const { apiKey, baseUrl } = tikhubConfig();
  if (!apiKey) return [];

  const limit = Math.min(Number(opts.limit) || 10, 20);
  const data = await fetchJson(
    `${baseUrl}/api/v1/xiaohongshu/web/search_notes?keyword=${encodeURIComponent(query)}&page=1&sort=general`,
    {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      timeoutMs: 12_000,
    }
  );

  const notes = data?.data?.items || data?.data?.data?.items || data?.data?.notes || data?.items || [];
  const items = [];
  const noteIdsForComments = [];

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
    if (noteIdsForComments.length < 2) noteIdsForComments.push(noteId);
  }

  // Optionally pull top comments from top 2 XHS notes (the goldmine of CN pushback!)
  if (opts.withComments && noteIdsForComments.length > 0) {
    const commentResults = await Promise.allSettled(
      noteIdsForComments.map((nid) => fetchNoteComments(nid, { limit: 6 }))
    );
    for (const r of commentResults) {
      if (r.status === 'fulfilled' && Array.isArray(r.value?.comments)) {
        items.push(...r.value.comments);
      }
    }
  }

  return items;
}

/**
 * Search Weibo posts via TikHub when TIKHUB_API_KEY is configured.
 */
export async function searchWeibo(query, { limit = 8 } = {}) {
  const { apiKey, baseUrl } = tikhubConfig();
  if (!apiKey) return [];

  try {
    const data = await fetchJson(
      `${baseUrl}/api/v1/weibo/web/fetch_search_notes?keyword=${encodeURIComponent(query)}&page=1`,
      { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, timeoutMs: 10_000 }
    );
    const cards = data?.data?.cards || data?.data?.list || data?.cards || [];
    const items = [];
    for (const c of cards) {
      const mblog = c.mblog || c;
      const text = String(mblog.text_raw || mblog.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const mid = mblog.mid || mblog.id || items.length;
      items.push({
        source: 'weibo',
        kind: 'post',
        id: `wb-${mid}`,
        title: clipText(text, 90),
        author: mblog.user?.screen_name || 'weibo_user',
        published_at: toIsoTime(mblog.created_at),
        url: mblog.scheme || `https://m.weibo.cn/detail/${mid}`,
        snippet: clipText(text, 550),
        metrics: {
          likes: mblog.attitudes_count ?? 0,
          comments: mblog.comments_count ?? 0,
          reposts: mblog.reposts_count ?? 0,
        },
        signal_role: 'social_recommendation',
      });
      if (items.length >= limit) break;
    }
    return items;
  } catch {
    return [];
  }
}

/**
 * Fetch Weibo Hot Search board via TikHub (powers `wind hot` / `wind feed` when TIKHUB_API_KEY is set).
 */
export async function fetchWeiboHot({ limit = 10 } = {}) {
  const { apiKey, baseUrl } = tikhubConfig();
  if (!apiKey) return [];

  try {
    const data = await fetchJson(
      `${baseUrl}/api/v1/weibo/web/fetch_hot_search`,
      { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, timeoutMs: 9000 }
    );
    const list = data?.data?.realtime || data?.data?.data?.realtime || data?.data?.band_list || [];
    return list.slice(0, limit).map((row, idx) => {
      const word = row.word || row.note || row.title || '';
      const rawHeat = Number(row.num || row.raw_hot || 0);
      return {
        source: 'weibo',
        category: 'WEIBO HOT',
        title: word,
        url: `https://s.weibo.com/weibo?q=${encodeURIComponent(word)}`,
        discussion_url: `https://s.weibo.com/weibo?q=${encodeURIComponent(word)}`,
        published_at: new Date().toISOString(),
        why_hot: `微博热搜 #${idx + 1} · 热度 ${rawHeat > 0 ? rawHeat.toLocaleString() : '飙升'}${row.label_name ? ` [${row.label_name}]` : ''}`,
        heat_score: Number((8.5 - idx * 0.35).toFixed(3)),
        suggested_query: word,
        metrics: { rank: idx + 1, heat: rawHeat },
      };
    }).filter((x) => x.title);
  } catch {
    return [];
  }
}
