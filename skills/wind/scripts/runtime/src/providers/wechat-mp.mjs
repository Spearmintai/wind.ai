/**
 * WeChat Official Account (微信公众号) + RSS/Atom Feeds Provider (`src/providers/wechat-mp.mjs`)
 *
 * Zero API keys:
 *   - Direct full-article parser for `mp.weixin.qq.com/s/...` (clean title, account name, publish time, body, digest, cover)
 *   - Zero-key search via `site:mp.weixin.qq.com` (cn.bing.com RSS/HTML + Baidu)
 *   - Subscribed RSS/Atom feeds stored in `~/.wind/feeds.json` (works with WeWe-RSS 公众号转 RSS,
 *     individual blogs, Substack, OpenAI/Anthropic/DeepMind blogs, etc.)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  fetchText,
  fetchWithTimeout,
  toIsoTime,
  clipText,
  stripHtml,
  getWindHome,
  ensureWindHome,
  readJsonFile,
} from '../utils.mjs';
import { parseBingRss, parseBaiduHtml } from './web.mjs';

export const name = 'wechat';
export const label = 'WeChat Official Accounts (公众号) + RSS/Atom Feeds';
export const requiresAuth = false;

export function isConfigured() {
  return true;
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&nbsp;|&ensp;|&emsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      try { return String.fromCodePoint(Number(n)); } catch { return ''; }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; }
    });
}

export function isWechatMpUrl(url) {
  try {
    const u = new URL(url);
    return /(^|\.)mp\.weixin\.qq\.com$/i.test(u.hostname) || /(^|\.)weixin\.qq\.com$/i.test(u.hostname) && u.pathname.startsWith('/s');
  } catch {
    return /^https?:\/\/mp\.weixin\.qq\.com\//i.test(String(url || ''));
  }
}

/**
 * Extract clean article fields from raw mp.weixin.qq.com HTML.
 */
export function parseWechatMpHtml(html, url = '') {
  const raw = String(html || '');

  const og = {};
  for (const m of raw.matchAll(/<meta[^>]+property=["']og:([^"']+)["'][^>]+content=["']([^"']*)["']/gi)) {
    og[m[1].toLowerCase()] = decodeEntities(m[2]);
  }
  const metaAuthor = decodeEntities(raw.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']*)["']/i)?.[1] || '');
  const metaDesc = decodeEntities(raw.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] || '');

  const title =
    og.title ||
    decodeEntities(stripHtml(raw.match(/<span[^>]+class=["'][^"']*js_title_inner[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] || '')) ||
    decodeEntities(stripHtml(raw.match(/id=["']activity-name["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '')) ||
    decodeEntities(stripHtml(raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '')) ||
    url;

  const nicknameVar = raw.match(/var\s+nickname\s*=\s*htmlDecode\(\s*["']([^"']+)["']\s*\)/i)?.[1]
    || raw.match(/var\s+nickname\s*=\s*["']([^"']+)["']/i)?.[1];
  const jsName = decodeEntities(stripHtml(raw.match(/id=["']js_name["'][^>]*>([\s\S]*?)<\/a>/i)?.[1] || '')).trim();
  const account = decodeEntities(nicknameVar || jsName || '').trim();

  const authorVar = raw.match(/var\s+author\s*=\s*["']([^"']*)["']/i)?.[1] || '';
  const author = decodeEntities(authorVar || og['article:author'] || metaAuthor || '').trim();

  const ctMatch = raw.match(/var\s+ct\s*=\s*["'](\d{9,12})["']/i) || raw.match(/create_time\s*:\s*JsDecode\(\s*['"](\d{9,12})['"]\s*\)/i);
  const publishedAt = ctMatch ? toIsoTime(Number(ctMatch[1])) : null;

  const digest = og.description || metaDesc || '';

  // Slice body from id="js_content" until its closing area (next major script/footer marker)
  let bodyHtml = '';
  const jsIdx = raw.search(/id=["']js_content["']/i);
  if (jsIdx !== -1) {
    const startTagEnd = raw.indexOf('>', jsIdx);
    const tail = raw.slice(startTagEnd + 1);
    // Cut at common trailing markers after article content
    const endMarkers = [
      /<script[\s>]/i,
      /id=["']js_tags["']/i,
      /id=["']js_pc_qr_code["']/i,
      /class=["'][^"']*rich_media_tool/i,
      /id=["']content_bottom_area["']/i,
    ];
    let endIdx = tail.length;
    for (const re of endMarkers) {
      const m = tail.match(re);
      if (m && m.index !== undefined && m.index > 200 && m.index < endIdx) endIdx = m.index;
    }
    bodyHtml = tail.slice(0, endIdx);
  }

  let contentText = '';
  if (bodyHtml) {
    const withBreaks = bodyHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|section|div|h[1-6]|li|blockquote)>/gi, '\n');
    contentText = decodeEntities(stripHtml(withBreaks))
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // Fallback: if slicing failed, strip whole page and drop known chrome noise
  if (contentText.length < 80) {
    contentText = decodeEntities(stripHtml(raw.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')))
      .replace(/在小说阅读器读本章|在公众号小说中沉浸阅读|去阅读/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return {
    title: title.trim(),
    account,
    author,
    published_at: publishedAt,
    digest: clipText(digest, 200),
    cover_image: og.image || '',
    content_text: contentText,
    chars: contentText.length,
  };
}

/**
 * Fetch and parse a full WeChat Official Account article URL.
 */
export async function fetchWechatMpArticle(url) {
  const res = await fetchWithTimeout(url, { timeoutMs: 8000, headers: BROWSER_HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching WeChat article`);
  const html = await res.text();
  const parsed = parseWechatMpHtml(html, url);
  const cleanUrl = url.split('#')[0];
  return {
    source: 'wechat_mp',
    kind: 'article',
    id: `wxmp-${Buffer.from(cleanUrl).toString('base64url').slice(0, 14)}`,
    title: parsed.title,
    author: parsed.account || parsed.author || '公众号',
    published_at: parsed.published_at || new Date().toISOString(),
    url: cleanUrl,
    snippet: clipText(parsed.digest || parsed.content_text, 600),
    full_text: parsed.content_text.slice(0, 20_000),
    metrics: {
      account: parsed.account,
      author: parsed.author,
      chars: parsed.chars,
      cover_image: parsed.cover_image,
      via: 'wechat_mp_direct',
    },
    signal_role: 'web_context',
  };
}

/**
 * Parse Toutiao search HTML embedded JSON cards for WeChat Official Account (`mp.weixin.qq.com`) articles.
 */
export function parseToutiaoWechatHtml(html, limit = 10) {
  const out = [];
  const seen = new Set();
  const blocks = [...String(html || '').matchAll(/<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of blocks) {
    let j;
    try {
      j = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const s = JSON.stringify(j);
    if (!s.includes('mp.weixin.qq.com')) continue;
    const d = j.data || j;
    const url = String(d.article_url || d.url || '').replace(/^http:\/\//i, 'https://');
    if (!/^https?:\/\/mp\.weixin\.qq\.com\//i.test(url)) continue;
    const cleanUrl = url.split('#')[0];
    if (seen.has(cleanUrl.toLowerCase())) continue;
    seen.add(cleanUrl.toLowerCase());
    const title = decodeEntities(String(d.title || d.article_title || d.share?.title || '')).trim();
    if (!title) continue;
    const src = decodeEntities(String(d.source || d.media_name || d.user_info?.name || '公众号')).trim();
    const pubSec = Number(d.publish_time || d.datetime || 0);
    const snippet = decodeEntities(String(d.abstract || d.content || d.summary || '')).trim();
    out.push({
      source: 'wechat_mp',
      kind: 'article',
      id: `wxmp-tt-${Buffer.from(cleanUrl).toString('base64url').slice(0, 14)}`,
      title: clipText(title, 160),
      author: src || 'mp.weixin.qq.com',
      published_at: pubSec ? toIsoTime(pubSec < 1e12 ? pubSec * 1000 : pubSec) : null,
      url: cleanUrl,
      snippet: clipText(snippet || `微信公众号文章 · ${src}`, 550),
      metrics: { account: src, via: 'toutiao_wechat' },
      signal_role: 'web_context',
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Zero-key WeChat Official Account search across Toutiao (primary, returns real mp.weixin articles),
 * Bing RSS/HTML, and Baidu.
 */
export async function searchWechatMp(query, { limit = 6, deep = false } = {}) {
  const items = [];
  const seen = new Set();

  const pushItem = (it) => {
    const u = String(it.url || '').split('#')[0].toLowerCase();
    if (!u || seen.has(u)) return;
    seen.add(u);
    items.push({
      ...it,
      source: 'wechat_mp',
      kind: 'article',
      signal_role: 'web_context',
    });
  };

  const encTt = encodeURIComponent(`${query} 公众号`);
  const encBing = encodeURIComponent(`site:mp.weixin.qq.com ${query}`);
  const encBaidu = encodeURIComponent(`site:mp.weixin.qq.com ${query}`);

  const [ttRes, bingRes, baiduRes] = await Promise.allSettled([
    fetchText(`https://so.toutiao.com/search?dvpf=pc&keyword=${encTt}`, { timeoutMs: 6000, headers: BROWSER_HEADERS })
      .then((html) => parseToutiaoWechatHtml(html, limit + 4)),
    fetchText(`https://cn.bing.com/search?q=${encBing}&format=rss`, { timeoutMs: 5000, headers: BROWSER_HEADERS })
      .then((xml) => parseBingRss(xml, limit + 4)),
    fetchText(`https://www.baidu.com/s?wd=${encBaidu}`, { timeoutMs: 5500, headers: BROWSER_HEADERS })
      .then((html) => parseBaiduHtml(html, limit + 4)),
  ]);

  if (ttRes.status === 'fulfilled') {
    for (const it of ttRes.value) pushItem(it);
  }
  if (bingRes.status === 'fulfilled') {
    for (const it of bingRes.value) {
      if (/mp\.weixin\.qq\.com/i.test(it.url)) {
        pushItem({
          ...it,
          source: 'wechat_mp',
          id: `wxmp-s-${Buffer.from(it.url).toString('base64url').slice(0, 14)}`,
          author: (() => { try { return new URL(it.url).hostname; } catch { return 'mp.weixin.qq.com'; } })(),
        });
      }
    }
  }
  if (baiduRes.status === 'fulfilled') {
    for (const it of baiduRes.value) {
      if (/mp\.weixin\.qq\.com/i.test(it.url)) {
        pushItem({
          ...it,
          source: 'wechat_mp',
          id: `wxmp-s-${Buffer.from(it.url).toString('base64url').slice(0, 14)}`,
          author: 'mp.weixin.qq.com',
        });
      }
    }
  }

  // Optionally fetch clean full text for top 2 results when deep
  if (deep && items.length > 0) {
    const top = items.slice(0, 2);
    const fulls = await Promise.allSettled(top.map((it) => fetchWechatMpArticle(it.url)));
    for (let i = 0; i < fulls.length; i++) {
      if (fulls[i].status === 'fulfilled') {
        const a = fulls[i].value;
        top[i].title = a.title || top[i].title;
        top[i].author = a.author || top[i].author;
        top[i].published_at = a.published_at || top[i].published_at;
        top[i].full_text = a.full_text;
        top[i].snippet = clipText(a.snippet || a.full_text, 550);
        top[i].metrics = { ...(top[i].metrics || {}), ...a.metrics };
      }
    }
  }

  return items.slice(0, limit);
}

/* ------------------------------ RSS / Atom Feeds ------------------------------ */

export function getFeedsPath(customPath = null) {
  if (customPath) return path.resolve(customPath);
  ensureWindHome();
  return path.join(getWindHome(), 'feeds.json');
}

export function loadFeeds(customPath = null) {
  const fp = getFeedsPath(customPath);
  if (!fs.existsSync(fp)) return { schema: 'wind.feeds.v1', feeds: [] };
  try {
    const raw = readJsonFile(fp);
    return { schema: 'wind.feeds.v1', feeds: Array.isArray(raw.feeds) ? raw.feeds : [] };
  } catch {
    return { schema: 'wind.feeds.v1', feeds: [] };
  }
}

export function saveFeeds(data, customPath = null) {
  const fp = getFeedsPath(customPath);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const next = { schema: 'wind.feeds.v1', feeds: Array.isArray(data.feeds) ? data.feeds : [] };
  fs.writeFileSync(fp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

export function addFeed(feedName, url, tags = [], customPath = null) {
  const data = loadFeeds(customPath);
  const key = String(feedName || '').trim();
  if (!key || !url) throw new Error('addFeed requires <name> <url>');
  data.feeds = data.feeds.filter((f) => f.name.toLowerCase() !== key.toLowerCase());
  data.feeds.push({
    name: key,
    url: String(url).trim(),
    tags: Array.isArray(tags) ? tags : String(tags || '').split(',').map((s) => s.trim()).filter(Boolean),
    added_at: new Date().toISOString(),
  });
  return saveFeeds(data, customPath);
}

export function removeFeed(feedName, customPath = null) {
  const data = loadFeeds(customPath);
  const key = String(feedName || '').trim().toLowerCase();
  data.feeds = data.feeds.filter((f) => f.name.toLowerCase() !== key && f.url.toLowerCase() !== key);
  return saveFeeds(data, customPath);
}

/**
 * Parse RSS 2.0 (`<item>`) or Atom (`<entry>`) XML into Wind signals.
 */
export function parseRssXml(xml, { feedName = 'RSS', feedUrl = '', limit = 12 } = {}) {
  const raw = String(xml || '');
  const out = [];

  const decodeCdata = (s) => decodeEntities(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim();

  const items = [...raw.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);
  for (const block of items) {
    const title = decodeCdata(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = decodeCdata(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '');
    const desc = decodeCdata(block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] || '');
    const content = decodeCdata(block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] || '');
    const pub = decodeCdata(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
    const author = decodeCdata(block.match(/<(?:dc:creator|author)[^>]*>([\s\S]*?)<\/(?:dc:creator|author)>/i)?.[1] || '');
    if (!title || !link) continue;
    const text = stripHtml(content || desc || '');
    out.push({
      source: 'rss',
      kind: 'article',
      id: `rss-${Buffer.from(link).toString('base64url').slice(0, 14)}`,
      title: clipText(title, 160),
      author: author || feedName,
      published_at: toIsoTime(pub) || new Date().toISOString(),
      url: link,
      snippet: clipText(text, 600),
      full_text: text.slice(0, 12_000),
      metrics: { feed: feedName, feed_url: feedUrl },
      signal_role: 'web_context',
    });
    if (out.length >= limit) break;
  }

  if (out.length === 0) {
    const entries = [...raw.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map((m) => m[0]);
    for (const block of entries) {
      const title = decodeCdata(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
      let link = '';
      const linkMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
      if (linkMatch) link = decodeCdata(linkMatch[1]);
      if (!link) link = decodeCdata(block.match(/<id[^>]*>([\s\S]*?)<\/id>/i)?.[1] || '');
      const summary = decodeCdata(block.match(/<(?:summary|content)[^>]*>([\s\S]*?)<\/(?:summary|content)>/i)?.[1] || '');
      const pub = decodeCdata(block.match(/<(?:published|updated)[^>]*>([\s\S]*?)<\/(?:published|updated)>/i)?.[1] || '');
      const author = decodeCdata(block.match(/<name[^>]*>([\s\S]*?)<\/name>/i)?.[1] || '');
      if (!title || !link) continue;
      const text = stripHtml(summary);
      out.push({
        source: 'rss',
        kind: 'article',
        id: `rss-${Buffer.from(link).toString('base64url').slice(0, 14)}`,
        title: clipText(title, 160),
        author: author || feedName,
        published_at: toIsoTime(pub) || new Date().toISOString(),
        url: link,
        snippet: clipText(text, 600),
        full_text: text.slice(0, 12_000),
        metrics: { feed: feedName, feed_url: feedUrl },
        signal_role: 'web_context',
      });
      if (out.length >= limit) break;
    }
  }

  return out;
}

export async function fetchFeed(feedUrl, { feedName = 'RSS', limit = 10 } = {}) {
  const xml = await fetchText(feedUrl, { timeoutMs: 8000, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
  return parseRssXml(xml, { feedName, feedUrl, limit });
}

export async function fetchSubscribedFeeds({ limit = 10, query = '' } = {}, customPath = null) {
  const { feeds } = loadFeeds(customPath);
  if (!feeds.length) return [];
  const q = String(query || '').toLowerCase().trim();
  const results = await Promise.allSettled(
    feeds.map((f) => fetchFeed(f.url, { feedName: f.name, limit: Math.min(limit, 8) }))
  );
  const items = [];
  const seen = new Set();
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const it of r.value) {
      if (q) {
        const hay = `${it.title} ${it.snippet} ${it.author}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const key = it.url.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(it);
    }
  }
  items.sort((a, b) => Date.parse(b.published_at || 0) - Date.parse(a.published_at || 0));
  return items.slice(0, limit);
}

/**
 * Sweep provider entry point: WeChat MP zero-key search + subscribed RSS feeds.
 */
export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 6, 12);
  const [wxRes, rssRes] = await Promise.allSettled([
    searchWechatMp(query, { limit: Math.ceil(limit * 0.75), deep: Boolean(opts.deep) }),
    fetchSubscribedFeeds({ limit: Math.ceil(limit * 0.5), query }),
  ]);
  const items = [];
  if (wxRes.status === 'fulfilled') items.push(...wxRes.value);
  if (rssRes.status === 'fulfilled') items.push(...rssRes.value);
  return items.slice(0, limit);
}
