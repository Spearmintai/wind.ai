/**
 * X (Twitter) live provider — Sorsa, TwitterAPI.io and SocialData.tools.
 * Supports:
 *   - search(query, opts) — Latest / Top tweets + Quote Tweets
 *   - fetchTweetThread(tweetId, opts) — Replies + Quote-tweet pushback
 *   - fetchUserTimeline(username, opts) — Latest tweets from a key researcher/founder
 */

import { fetchJson, toIsoTime, clipText, getSetting } from '../utils.mjs';

export const name = 'x';
export const label = 'X / Twitter (Latest, Replies & Quote Pushback)';
export const requiresAuth = true;

function sorsaKey() {
  return getSetting('WIND_SORSA_API_KEY', 'sorsaApiKey')?.trim();
}

function sorsaRequest(path, body) {
  return fetchJson(`https://api.sorsa.io/v3/${path}`, {
    method: 'POST',
    redirect: 'error',
    headers: { ApiKey: sorsaKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs: 10_000,
  });
}

export function isConfigured() {
  return Boolean(
    sorsaKey() ||
    getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey') ||
    getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey')
  );
}

function normalizeTwitterApiIoTweet(t, roleOverride = null) {
  const handle = t.author?.userName || t.user?.username || t.user?.screen_name || 'unknown';
  const id = t.id || t.id_str;
  const text = t.text || t.full_text || '';
  const isQuote = Boolean(roleOverride === 'quote' || t.quoted_tweet || t.quoted_status || t.is_quote_status);
  return {
    source: 'x',
    kind: roleOverride === 'reply' ? 'comment' : isQuote ? 'quote_tweet' : 'tweet',
    id: `x-${id}`,
    title: `@${handle}: ${clipText(text, 95)}`,
    author: `@${handle}`,
    published_at: toIsoTime(t.createdAt || t.created_at),
    url: t.url || `https://x.com/${handle}/status/${id}`,
    snippet: clipText(text, 650),
    metrics: {
      likes: t.likeCount ?? t.likes_count ?? t.favorite_count ?? 0,
      retweets: t.retweetCount ?? t.retweet_count ?? 0,
      quotes: t.quoteCount ?? t.quote_count ?? 0,
      replies: t.replyCount ?? t.reply_count ?? 0,
      views: t.viewCount ?? t.view_count ?? t.views_count ?? null,
      followers: t.author?.followers ?? t.user?.followers_count ?? null,
    },
    signal_role: (roleOverride === 'reply' || isQuote) ? 'comment_pushback' : 'primary_or_launch',
  };
}

function normalizeSocialDataTweet(t, roleOverride = null) {
  const handle = t.user?.screen_name || 'unknown';
  const id = t.id_str || t.id;
  const text = t.full_text || t.text || '';
  const isQuote = Boolean(t.quoted_status);
  return {
    source: 'x',
    kind: roleOverride === 'reply' ? 'comment' : isQuote ? 'quote_tweet' : 'tweet',
    id: `x-${id}`,
    title: `@${handle}: ${clipText(text, 95)}`,
    author: `@${handle}` + (t.user?.name ? ` (${t.user.name})` : ''),
    published_at: toIsoTime(t.tweet_created_at || t.created_at),
    url: `https://x.com/${handle}/status/${id}`,
    snippet: clipText(text, 650),
    metrics: {
      likes: t.favorite_count ?? 0,
      retweets: t.retweet_count ?? 0,
      quotes: t.quote_count ?? 0,
      replies: t.reply_count ?? 0,
      views: t.views_count ?? null,
      followers: t.user?.followers_count ?? null,
    },
    signal_role: (roleOverride === 'reply' || isQuote) ? 'comment_pushback' : 'primary_or_launch',
  };
}

/**
 * Time-truncated X search: Twitter's native `since:YYYY-MM-DD until:YYYY-MM-DD` operators
 * (UTC dates; `until:` is exclusive, so we add one day to the window end).
 */
export function buildXTimeQuery(query, dateRange) {
  const q = String(query || '').trim();
  if (!dateRange) return q;
  const startMs = dateRange.start_ms ?? Date.parse(dateRange.start_iso || dateRange.start || '');
  const endMs = dateRange.end_ms ?? Date.parse(dateRange.end_iso || dateRange.end || '');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return q;
  const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
  return `${q} since:${ymd(startMs)} until:${ymd(endMs + 86_400_000)}`;
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 12, 25);
  const twitterApiIoKey = getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey');
  const socialDataKey = getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey');
  const timedQuery = buildXTimeQuery(query, opts.dateRange);

  if (sorsaKey()) {
    const data = await sorsaRequest('search-tweets', { query, order: opts.mode === 'top' ? 'popular' : 'latest' });
    return (data.tweets ?? []).slice(0, limit).map((t) => normalizeTwitterApiIoTweet(t));
  }

  if (twitterApiIoKey) {
    const queryType = opts.mode === 'top' ? 'Top' : 'Latest';
    const data = await fetchJson(
      `https://api.twitterapi.io/twitter/tweet/advanced_search?query=${encodeURIComponent(timedQuery)}&queryType=${queryType}`,
      { headers: { 'X-API-Key': twitterApiIoKey }, timeoutMs: 10_000 }
    );
    const tweets = Array.isArray(data?.tweets) ? data.tweets : [];
    return tweets.slice(0, limit).map((t) => normalizeTwitterApiIoTweet(t));
  }

  if (socialDataKey) {
    const type = opts.mode === 'top' ? 'Top' : 'Latest';
    const data = await fetchJson(
      `https://api.socialdata.tools/twitter/search?query=${encodeURIComponent(timedQuery)}&type=${type}`,
      { headers: { Authorization: `Bearer ${socialDataKey}`, Accept: 'application/json' }, timeoutMs: 10_000 }
    );
    const tweets = Array.isArray(data?.tweets) ? data.tweets : [];
    return tweets.slice(0, limit).map((t) => normalizeSocialDataTweet(t));
  }

  return [];
}

/**
 * Fetch replies + quote tweets for a specific X status ID.
 */
export async function fetchTweetThread(tweetId, { limit = 20 } = {}) {
  const id = String(tweetId || '').match(/(\d{10,25})/)?.[1] || String(tweetId || '').trim();
  const twitterApiIoKey = getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey');
  const socialDataKey = getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey');

  if (!sorsaKey() && !twitterApiIoKey && !socialDataKey) {
    return {
      source: 'x',
      tweet_id: id,
      url: `https://x.com/i/status/${id}`,
      unconfigured: true,
      hint: 'Set WIND_SORSA_API_KEY, TWITTERAPI_IO_KEY or SOCIALDATA_API_KEY to fetch live X replies & quote-tweets.',
      comments: [],
    };
  }

  if (sorsaKey() || twitterApiIoKey) {
    const headers = { 'X-API-Key': twitterApiIoKey };
    const [repliesRes, quotesRes] = await Promise.allSettled(sorsaKey() ? [
      sorsaRequest('comments', { tweet_link: id }),
      sorsaRequest('quotes', { tweet_link: id }),
    ] : [
      fetchJson(`https://api.twitterapi.io/twitter/tweet/replies?tweetId=${encodeURIComponent(id)}`, { headers, timeoutMs: 10_000 }),
      fetchJson(`https://api.twitterapi.io/twitter/tweet/quotes?tweetId=${encodeURIComponent(id)}`, { headers, timeoutMs: 10_000 }),
    ]);
    const comments = [];
    if (repliesRes.status === 'fulfilled') {
      const list = repliesRes.value?.tweets || repliesRes.value?.replies || [];
      for (const t of list) comments.push(normalizeTwitterApiIoTweet(t, 'reply'));
    }
    if (quotesRes.status === 'fulfilled') {
      const list = quotesRes.value?.tweets || quotesRes.value?.quotes || [];
      for (const t of list) comments.push(normalizeTwitterApiIoTweet(t, 'quote'));
    }
    return {
      source: 'x',
      tweet_id: id,
      url: `https://x.com/i/status/${id}`,
      total_comments: comments.length,
      comments: comments.slice(0, limit),
    };
  }

  // SocialData fallback via conversation_id + quoted_tweet_id
  const headers = { Authorization: `Bearer ${socialDataKey}`, Accept: 'application/json' };
  const [convRes, quoteRes] = await Promise.allSettled([
    fetchJson(`https://api.socialdata.tools/twitter/search?query=${encodeURIComponent(`conversation_id:${id}`)}&type=Top`, { headers, timeoutMs: 10_000 }),
    fetchJson(`https://api.socialdata.tools/twitter/search?query=${encodeURIComponent(`quoted_tweet_id:${id}`)}&type=Top`, { headers, timeoutMs: 10_000 }),
  ]);
  const comments = [];
  if (convRes.status === 'fulfilled' && Array.isArray(convRes.value?.tweets)) {
    for (const t of convRes.value.tweets) comments.push(normalizeSocialDataTweet(t, 'reply'));
  }
  if (quoteRes.status === 'fulfilled' && Array.isArray(quoteRes.value?.tweets)) {
    for (const t of quoteRes.value.tweets) comments.push(normalizeSocialDataTweet(t, 'quote'));
  }
  return {
    source: 'x',
    tweet_id: id,
    url: `https://x.com/i/status/${id}`,
    total_comments: comments.length,
    comments: comments.slice(0, limit),
  };
}

/**
 * Fetch latest tweets from a specific X username (for `wind watch` / `wind whois`).
 */
export async function fetchUserTimeline(username, { limit = 10 } = {}) {
  const handle = String(username || '').replace(/^@/, '').trim();
  const twitterApiIoKey = getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey');
  const socialDataKey = getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey');

  if (sorsaKey()) {
    const data = await sorsaRequest('user-tweets', { username: handle, type: 'posts' });
    return (data.tweets ?? []).slice(0, limit).map((t) => normalizeTwitterApiIoTweet(t));
  }

  if (twitterApiIoKey) {
    const data = await fetchJson(
      `https://api.twitterapi.io/twitter/user/last_tweets?userName=${encodeURIComponent(handle)}`,
      { headers: { 'X-API-Key': twitterApiIoKey }, timeoutMs: 10_000 }
    );
    const tweets = data?.data?.tweets || data?.tweets || [];
    return tweets.slice(0, limit).map((t) => normalizeTwitterApiIoTweet(t));
  }
  if (socialDataKey) {
    return search(`from:${handle}`, { limit });
  }
  return [];
}
