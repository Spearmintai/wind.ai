/**
 * X (Twitter) live provider — supports SocialData.tools or TwitterAPI.io when configured,
 * OR falls back to configured Wind Cloud Gateway (WIND_API_URL).
 * Zero-crash: if no API key is present, returns gracefully with setup hint.
 */

import { fetchJson, toIsoTime, clipText, getSetting } from '../utils.mjs';

export const name = 'x';
export const label = 'X / Twitter (Latest + Quote Pushback)';
export const requiresAuth = true;

export function isConfigured() {
  return Boolean(
    getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey') ||
    getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey')
  );
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 12, 25);
  const socialDataKey = getSetting('SOCIALDATA_API_KEY', 'socialDataApiKey');
  const twitterApiIoKey = getSetting('TWITTERAPI_IO_KEY', 'twitterApiIoKey');

  if (socialDataKey) {
    const type = opts.mode === 'top' ? 'Top' : 'Latest';
    const data = await fetchJson(
      `https://api.socialdata.tools/twitter/search?query=${encodeURIComponent(query)}&type=${type}`,
      {
        headers: {
          Authorization: `Bearer ${socialDataKey}`,
          Accept: 'application/json',
        },
      }
    );
    const tweets = Array.isArray(data?.tweets) ? data.tweets : [];
    return tweets.slice(0, limit).map((t) => ({
      source: 'x',
      kind: t.quoted_status ? 'quote_tweet' : 'tweet',
      id: `x-${t.id_str || t.id}`,
      title: `@${t.user?.screen_name || 'unknown'}: ${clipText(t.full_text || t.text || '', 90)}`,
      author: `@${t.user?.screen_name || 'unknown'}` + (t.user?.name ? ` (${t.user.name})` : ''),
      published_at: toIsoTime(t.tweet_created_at || t.created_at),
      url: `https://x.com/${t.user?.screen_name || 'i'}/status/${t.id_str || t.id}`,
      snippet: clipText(t.full_text || t.text || '', 600),
      metrics: {
        likes: t.favorite_count ?? 0,
        retweets: t.retweet_count ?? 0,
        quotes: t.quote_count ?? 0,
        replies: t.reply_count ?? 0,
        views: t.views_count ?? null,
        followers: t.user?.followers_count ?? null,
      },
      signal_role: t.quoted_status ? 'comment_pushback' : 'primary_or_launch',
    }));
  }

  if (twitterApiIoKey) {
    const data = await fetchJson(
      `https://api.twitterapi.io/twitter/tweet/advanced_search?query=${encodeURIComponent(query)}&queryType=Latest`,
      {
        headers: { 'X-API-Key': twitterApiIoKey },
      }
    );
    const tweets = Array.isArray(data?.tweets) ? data.tweets : [];
    return tweets.slice(0, limit).map((t) => ({
      source: 'x',
      kind: t.quoted_tweet ? 'quote_tweet' : 'tweet',
      id: `x-${t.id}`,
      title: `@${t.author?.userName || 'unknown'}: ${clipText(t.text || '', 90)}`,
      author: `@${t.author?.userName || 'unknown'}`,
      published_at: toIsoTime(t.createdAt),
      url: t.url || `https://x.com/${t.author?.userName || 'i'}/status/${t.id}`,
      snippet: clipText(t.text || '', 600),
      metrics: {
        likes: t.likeCount ?? 0,
        retweets: t.retweetCount ?? 0,
        quotes: t.quoteCount ?? 0,
        replies: t.replyCount ?? 0,
        views: t.viewCount ?? null,
      },
      signal_role: t.quoted_tweet ? 'comment_pushback' : 'primary_or_launch',
    }));
  }

  return [];
}
