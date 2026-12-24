/**
 * General live web search & URL reader provider (Zero-Key + China-network friendly):
 * - Search waterfall:
 *     1) Tavily API if TAVILY_API_KEY is configured
 *     2) cn.bing.com RSS + HTML search (works fast in both mainland China and global networks, 0 keys)
 *     3) Baidu search HTML parser (strong Chinese news/Zhihu/company coverage, 0 keys)
 *     4) DuckDuckGo Instant Answer (fast secondary fallback)
 * - URL Reader (`readUrl`):
 *     1) Direct HTTP fetch + clean HTML-to-text extraction (fast, zero proxy dependency, works on domestic sites)
 *     2) Jina Reader (`r.jina.ai`) fallback when direct fetch fails, is blocked, or yields JS-empty shell
 */

import { fetchJson, fetchText, fetchWithTimeout, toIsoTime, clipText, stripHtml, getSetting } from '../utils.mjs';

export const name = 'web';
export const label = 'Web / Bing + Baidu + Direct HTML + Jina Reader (+ optional Tavily)';
export const requiresAuth = false;

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

function decodeEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&ensp;|&emsp;|&nbsp;/g, ' ')
    .replace(/&#0183;|&middot;/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse Bing localized pubDate strings like "周五, 18 12月 2026 09:06:00 GMT" or standard RFC2822.
 */
export function parseBingPubDate(raw) {
  if (!raw) return null;
  const direct = toIsoTime(raw);
  if (direct) return direct;
  const cnMatch = String(raw).match(/(\d{1,2})\s+(\d{1,2})月\s+(\d{4})\s+(\d{2}:\d{2}:\d{2})\s*GMT/i);
  if (cnMatch) {
    const [, dd, mm, yyyy, time] = cnMatch;
    const iso = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T${time}Z`;
    return toIsoTime(iso);
  }
  return null;
}

/**
 * Parse cn.bing.com RSS XML into normalized Wind signals.
 */
export function parseBingRss(xml, limit = 8) {
  const items = [];
  const blocks = String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of blocks) {
    const chunk = m[1];
    const title = decodeEntities(chunk.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = decodeEntities(chunk.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
    const desc = decodeEntities(chunk.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '');
    const pubDate = decodeEntities(chunk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
    if (!title || !link || !link.startsWith('http')) continue;
    const host = (() => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return 'web'; } })();
    const isPushback = /zhihu\.com|v2ex\.com|reddit\.com|xiaohongshu\.com|tieba\.baidu\.com/i.test(host);
    items.push({
      source: host.includes('zhihu.com') ? 'zhihu' : 'web',
      kind: host.includes('zhihu.com') ? 'discussion' : 'article',
      id: `bing-rss-${Buffer.from(link).toString('base64url').slice(0, 14)}`,
      title: clipText(title, 140),
      author: host,
      published_at: parseBingPubDate(pubDate),
      url: link,
      snippet: clipText(stripHtml(desc), 500),
      metrics: { engine: 'cn.bing.rss' },
      signal_role: isPushback ? 'comment_pushback' : 'web_context',
    });
    if (items.length >= limit) break;
  }
  return items;
}

/**
 * Parse cn.bing.com HTML search results (`li.b_algo`) as fallback if RSS is empty.
 */
export function parseBingHtml(html, limit = 8) {
  const items = [];
  const blocks = String(html || '').matchAll(/<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi);
  for (const m of blocks) {
    const chunk = m[1];
    const h2 = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '';
    const link = decodeEntities(h2.match(/href="([^"]+)"/i)?.[1] || '');
    const title = decodeEntities(stripHtml(h2));
    const p = chunk.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
    const desc = decodeEntities(stripHtml(p)).replace(/阅读更多$/g, '').trim();
    if (!title || !link || !link.startsWith('http')) continue;
    const host = (() => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return 'web'; } })();
    items.push({
      source: host.includes('zhihu.com') ? 'zhihu' : 'web',
      kind: host.includes('zhihu.com') ? 'discussion' : 'article',
      id: `bing-html-${Buffer.from(link).toString('base64url').slice(0, 14)}`,
      title: clipText(title, 140),
      author: host,
      published_at: null,
      url: link,
      snippet: clipText(desc, 500),
      metrics: { engine: 'cn.bing.html' },
      signal_role: host.includes('zhihu.com') ? 'comment_pushback' : 'web_context',
    });
    if (items.length >= limit) break;
  }
  return items;
}

/**
 * Parse Baidu SERP HTML (`div.c-container`) for zero-key Chinese web/news/Zhihu results.
 */
export function parseBaiduHtml(html, limit = 8) {
  const items = [];
  const regex = /<div[^>]+class="[^"]*c-container[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]+class="[^"]*c-container|<div id="page"|$)/gi;
  for (const m of String(html || '').matchAll(regex)) {
    const openTag = m[0].slice(0, 400);
    const bodyHtml = m[1];
    const mu = decodeEntities(openTag.match(/\bmu="([^"]+)"/i)?.[1] || '');
    const h3 = bodyHtml.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] || '';
    const href = decodeEntities(h3.match(/href="([^"]+)"/i)?.[1] || '');
    const url = (mu && mu.startsWith('http') && !mu.includes('nourl.ubs.baidu.com')) ? mu : href;
    const title = decodeEntities(stripHtml(h3));
    if (!title || !url || !url.startsWith('http')) continue;
    if (/上条「百度AI」内容|百度为您找到/.test(title)) continue;

    // Clean out embedded JSON/script noise from Baidu card HTML
    const cleanedBody = stripHtml(
      bodyHtml
        .replace(/<!--s-data:[\s\S]*?-->/gi, ' ')
        .replace(/<h3[\s\S]*?<\/h3>/gi, ' ')
    )
      .replace(/\{"[^}]+"\}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'baidu'; } })();
    items.push({
      source: host.includes('zhihu.com') ? 'zhihu' : 'web',
      kind: host.includes('zhihu.com') ? 'discussion' : 'article',
      id: `baidu-${Buffer.from(url).toString('base64url').slice(0, 14)}`,
      title: clipText(title, 140),
      author: host,
      published_at: null,
      url,
      snippet: clipText(cleanedBody, 450),
      metrics: { engine: 'baidu' },
      signal_role: host.includes('zhihu.com') ? 'comment_pushback' : 'web_context',
    });
    if (items.length >= limit) break;
  }
  return items;
}

function hasCjk(str) {
  return /[\u4e00-\u9fff]/.test(String(str || ''));
}

// ---- Source quality: prefer clean English/tech sources over CSDN/Douyin-style SEO farms ----

// Primary / clean sources for technical & English queries (docs, repos, papers, HN, real tech press)
const CLEAN_TECH_HOST_RE = /(?:^|\.)(github\.com|github\.io|gitlab\.com|arxiv\.org|openreview\.net|huggingface\.co|paperswithcode\.com|stackoverflow\.com|stackexchange\.com|news\.ycombinator\.com|reddit\.com|wikipedia\.org|pytorch\.org|tensorflow\.org|npmjs\.com|pypi\.org|crates\.io|nodejs\.org|python\.org|mozilla\.org|w3\.org|openai\.com|anthropic\.com|deepmind\.google|blog\.google|research\.google|learn\.microsoft\.com|readthedocs\.io|dev\.to|substack\.com|medium\.com|theverge\.com|techcrunch\.com|arstechnica\.com|theregister\.com|venturebeat\.com|cnbc\.com|reuters\.com|bloomberg\.com|nytimes\.com|ft\.com|wsj\.com|apnews\.com|bbc\.com|bbc\.co\.uk|theguardian\.com|wired\.com|nature\.com|science\.org|acm\.org|ieee\.org|semanticscholar\.org|papers\.nips\.cc|proceedings\.neurips\.cc|openaccess\.thecvf\.com|aclanthology\.org|dl\.acm\.org|link\.springer\.com|sciencedirect\.com|v2ex\.com|phoronix\.com|lwn\.net|infoq\.com|thenewstack\.io|producthunt\.com|crunchbase\.com|hackernews\.com|rust-lang\.org|go\.dev|kubernetes\.io|docker\.com|peps\.python\.org)$/i;

// Noisy content farms / repost mills / short-video SEO pages
const SEO_FARM_HOST_RE = /(?:^|\.)(csdn\.net|douyin\.com|iesdouyin\.com|kuaishou\.com|ixigua\.com|haokan\.baidu\.com|360doc\.com|docin\.com|doc88\.com|book118\.com|jb51\.net|51cto\.com|baijiahao\.baidu\.com|toutiao\.com|bilibili\.com|zhidao\.baidu\.com|wenku\.baidu\.com|taobao\.com|tmall\.com|jd\.com|pinduoduo\.com|sohu\.com|163\.com|sina\.com\.cn|qq\.com|ifeng\.com|eastmoney\.com)$/i;

const TECH_QUERY_RE = /\b(api|sdk|cli|npm|pip|pypi|github|gitlab|repo|repository|python|javascript|typescript|node(?:\.?js)?|react|rust|golang|java|kotlin|swift|linux|docker|kubernetes|k8s|cuda|gpu|llm|llms|ai|ml|model|models|agent|agents|rag|mcp|vla|jepa|transformer|diffusion|benchmark|framework|library|compiler|kernel|open[- ]?source|arxiv|paper|papers|dataset|weights|finetune|fine[- ]?tuning|inference|training|tokenizer|embedding|vector|database|sql|http|https|json|yaml|wasm|webgpu|vllm|ollama|huggingface|deepseek|openai|claude|gemini|gpt|code|bug|error|install|config|release|version)\b/i;

/** True for English / technical queries where clean docs, repos, papers and tech press should outrank SEO farms. */
export function isTechnicalQuery(query) {
  const q = String(query || '').trim();
  if (!q) return false;
  if (!hasCjk(q)) return true;
  return TECH_QUERY_RE.test(q);
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}

/**
 * Host quality multiplier: 1.0 clean/primary sources, 0.35 SEO farms (technical queries),
 * 0.7 everything else. Non-technical (e.g. Chinese news) queries only mildly demote farms.
 */
export function hostQuality(url, { technical = false } = {}) {
  const host = hostOf(url);
  if (!host) return 0.5;
  if (SEO_FARM_HOST_RE.test(host)) return technical ? 0.35 : 0.8;
  if (CLEAN_TECH_HOST_RE.test(host) || /^(docs|developer|learn)\./.test(host)) return 1;
  return 0.7;
}

/**
 * Rank web search candidates by relevance × host quality. For technical queries, SEO farms
 * are pushed to the bottom and dropped entirely once at least 3 clean sources are available.
 * entries: [{ item, rel }] → returns ranked items (max `limit`).
 */
export function rankWebResults(entries = [], { query = '', limit = 8 } = {}) {
  const technical = isTechnicalQuery(query);
  const scored = (Array.isArray(entries) ? entries : [])
    .filter((e) => e && e.item && Number(e.rel) >= 0.3)
    .map((e) => {
      const quality = hostQuality(e.item.url, { technical });
      return { item: e.item, rel: Number(e.rel), quality, score: Number(e.rel) * quality };
    });
  const clean = scored.filter((e) => e.quality >= 0.7);
  const kept = technical && clean.length >= 3 ? clean : scored;
  kept.sort((a, b) => b.score - a.score || b.rel - a.rel);
  return kept.slice(0, Math.max(1, Number(limit) || 8)).map((e) => e.item);
}

/**
 * Score how well a result matches the user's query terms (eliminates Bing's occasional
 * partial-character fallbacks like "张（汉语汉字）" or "Jun Han K-pop" for "Junhan Sun JEPA").
 */
export function scoreQueryRelevance(item, query) {
  const haystack = `${item.title || ''} ${item.snippet || ''} ${item.url || ''}`.toLowerCase();
  const terms = String(query || '')
    .trim()
    .toLowerCase()
    .replace(/["'""'']/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return 1;

  let matched = 0;
  for (const t of terms) {
    if (haystack.includes(t)) {
      matched += 1;
    } else if (hasCjk(t) && t.length >= 2) {
      // Partial character match for CJK compound terms gets tiny credit only
      const chars = [...t];
      const hitChars = chars.filter((c) => haystack.includes(c)).length;
      if (hitChars === chars.length) matched += 0.85;
    }
  }
  return matched / terms.length;
}

async function searchBing(query, limit) {
  const enc = encodeURIComponent(query);
  // RSS is super clean & fast (~150-300ms) and works in mainland China
  try {
    const xml = await fetchText(`https://cn.bing.com/search?q=${enc}&format=rss`, {
      timeoutMs: 5000,
      headers: BROWSER_HEADERS,
    });
    const parsed = parseBingRss(xml, limit);
    if (parsed.length > 0) return parsed;
  } catch {
    // fall through to Bing HTML
  }

  try {
    const html = await fetchText(`https://cn.bing.com/search?q=${enc}&ensearch=0`, {
      timeoutMs: 5000,
      headers: BROWSER_HEADERS,
    });
    return parseBingHtml(html, limit);
  } catch {
    return [];
  }
}

async function searchBaidu(query, limit) {
  try {
    const html = await fetchText(`https://www.baidu.com/s?wd=${encodeURIComponent(query)}`, {
      timeoutMs: 5500,
      headers: BROWSER_HEADERS,
    });
    return parseBaiduHtml(html, limit);
  } catch {
    return [];
  }
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 16);
  const tavilyKey = getSetting('TAVILY_API_KEY', 'tavilyApiKey');

  if (tavilyKey) {
    const data = await fetchJson('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: tavilyKey,
        query,
        search_depth: 'advanced',
        max_results: limit,
        topic: opts.topic || 'news',
      }),
      timeoutMs: 8000,
    });
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.map((r, i) => ({
      source: 'web',
      kind: 'article',
      id: `web-tavily-${i}-${Buffer.from(r.url || String(i)).toString('base64url').slice(0, 10)}`,
      title: r.title || r.url,
      author: (() => { try { return new URL(r.url).hostname; } catch { return 'web'; } })(),
      published_at: toIsoTime(r.published_date),
      url: r.url,
      snippet: clipText(r.content || '', 600),
      metrics: { score: r.score ?? null, engine: 'tavily' },
      signal_role: 'web_context',
    }));
  }

  // Direct URL read when query itself is a URL
  if (/^https?:\/\//i.test(query.trim())) {
    const page = await readUrl(query.trim());
    return [page];
  }

  // Parallel zero-key search: Baidu + Bing for Chinese queries (Baidu has stronger CJK precision),
  // Bing primary for English queries
  const isZh = hasCjk(query);
  const tasks = isZh
    ? [searchBaidu(query, limit), searchBing(query, limit)]
    : [searchBing(query, limit)];

  const settled = await Promise.allSettled(tasks);
  const rawCombined = [];
  const seenUrls = new Set();

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const key = (item.url || '').toLowerCase().replace(/\/$/, '');
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      const rel = scoreQueryRelevance(item, query);
      rawCombined.push({ item, rel });
    }
  }

  // Drop 0-relevance noise (cn.bing.com occasionally returns cached unrelated pages when rate-throttled),
  // then rank by relevance × host quality so clean docs/repos/papers outrank CSDN/Douyin SEO farms.
  let combined = rankWebResults(rawCombined, { query, limit });

  // If still 0 results, try Baidu (for EN) + DDG Instant Answer
  if (combined.length === 0) {
    const [baiduRes, ddgRes] = await Promise.allSettled([
      isZh ? Promise.resolve([]) : searchBaidu(query, limit),
      fetchJson(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
        { timeoutMs: 4000 }
      ),
    ]);
    const fallback = [];
    if (baiduRes.status === 'fulfilled') {
      for (const item of baiduRes.value) fallback.push({ item, rel: scoreQueryRelevance(item, query) });
    }
    if (ddgRes.status === 'fulfilled' && ddgRes.value?.AbstractText) {
      fallback.push({ rel: 1, item: {
        source: 'web',
        kind: 'instant_answer',
        id: 'web-ddg-abstract',
        title: ddgRes.value.Heading || query,
        author: ddgRes.value.AbstractSource || 'DuckDuckGo',
        published_at: null,
        url: ddgRes.value.AbstractURL || '',
        snippet: clipText(ddgRes.value.AbstractText, 600),
        metrics: { engine: 'ddg' },
        signal_role: 'web_context',
      } });
    }
    combined = rankWebResults(fallback, { query, limit });
  }

  return combined.slice(0, limit);
}

/**
 * Extract readable title + main text directly from raw HTML (zero dependencies).
 */
export function extractReadableFromHtml(html, fallbackUrl = '') {
  const titleMatch = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeEntities(stripHtml(titleMatch ? titleMatch[1] : '')) || fallbackUrl;

  // Prefer <article> or <main> if present and non-trivial
  const mainMatch =
    String(html || '').match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
    String(html || '').match(/<main[^>]*>([\s\S]*?)<\/main>/i);

  const rawSection = (mainMatch && mainMatch[1].length > 300) ? mainMatch[1] : String(html || '');
  const cleaned = rawSection
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

  const text = decodeEntities(stripHtml(cleaned));
  return { title, text };
}

/**
 * Parse a github.com URL into an API-readable target:
 *   - github.com/owner/repo[#readme]          → { type: 'repo' }
 *   - github.com/owner/repo/tree/branch/...   → { type: 'repo' }
 *   - github.com/owner/repo/blob/branch/path  → { type: 'blob', branch, filePath }
 *   - github.com/owner/repo/issues|pull/N     → { type: 'issue', number }
 * Returns null for anything else (raw.githubusercontent.com etc. are fetched directly).
 */
export function parseGithubReadTarget(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'github.com') return null;
  const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts.length < 2) return null;
  const [owner, repo, kind, ...rest] = parts;
  if (kind === 'blob' && rest.length >= 2) {
    return { type: 'blob', owner, repo, branch: rest[0], filePath: rest.slice(1).join('/') };
  }
  if ((kind === 'issues' || kind === 'pull') && rest.length >= 1 && /^\d+$/.test(rest[0])) {
    return { type: 'issue', owner, repo, number: Number(rest[0]) };
  }
  if (!kind || kind === 'tree' || kind === '') {
    return { type: 'repo', owner, repo };
  }
  return null;
}

function ghReadHeaders(accept = 'application/vnd.github+json') {
  const token = getSetting('GITHUB_TOKEN', 'githubToken');
  const headers = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'wind-ai' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * Read a github.com URL through the GitHub API (README + repo metadata, raw blobs,
 * issue/PR bodies) instead of scraping the JS-heavy HTML page.
 */
async function readGithubViaApi(url, target) {
  const { owner, repo } = target;
  const repoApi = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  if (target.type === 'blob') {
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(target.branch)}/${target.filePath.split('/').map(encodeURIComponent).join('/')}`;
    const text = await fetchText(rawUrl, { timeoutMs: 8000, headers: { 'User-Agent': 'wind-ai' } });
    return {
      source: 'github',
      kind: 'page_read',
      id: `gh-file-${Buffer.from(url).toString('base64url').slice(0, 12)}`,
      title: `${owner}/${repo}/${target.filePath}`,
      author: owner,
      published_at: new Date().toISOString(),
      url,
      snippet: clipText(text, 2500),
      full_text: text.slice(0, 12_000),
      metrics: { chars: text.length, via: 'github_raw' },
      signal_role: 'primary_or_launch',
    };
  }

  if (target.type === 'issue') {
    const issue = await fetchJson(`${repoApi}/issues/${target.number}`, { headers: ghReadHeaders(), timeoutMs: 8000 });
    const body = String(issue.body || '');
    const text = `${issue.title || ''}\n\n${body}`.trim();
    return {
      source: 'github',
      kind: 'page_read',
      id: `gh-issue-${owner}-${repo}-${target.number}`,
      title: `${owner}/${repo} #${target.number}: ${issue.title || ''}`,
      author: issue.user?.login || owner,
      published_at: toIsoTime(issue.created_at),
      url,
      snippet: clipText(text, 2500),
      full_text: text.slice(0, 12_000),
      metrics: { chars: text.length, state: issue.state, comments: issue.comments ?? 0, via: 'github_api' },
      signal_role: 'comment_pushback',
    };
  }

  // repo root
  const meta = await fetchJson(repoApi, { headers: ghReadHeaders(), timeoutMs: 8000 });
  let readme = '';
  try {
    readme = await fetchText(`${repoApi}/readme`, { headers: ghReadHeaders('application/vnd.github.raw+json'), timeoutMs: 8000 });
  } catch {
    readme = '';
  }
  const header = [
    `${meta.full_name || `${owner}/${repo}`} — ${meta.description || ''}`.trim(),
    `⭐ ${meta.stargazers_count ?? 0} stars · ${meta.forks_count ?? 0} forks · ${meta.language || 'n/a'} · license: ${meta.license?.spdx_id || 'none'} · default branch: ${meta.default_branch || 'main'}`,
    meta.homepage ? `homepage: ${meta.homepage}` : '',
    Array.isArray(meta.topics) && meta.topics.length ? `topics: ${meta.topics.join(', ')}` : '',
    meta.archived ? 'ARCHIVED' : '',
  ].filter(Boolean).join('\n');
  const text = `${header}\n\n${readme}`.trim();
  return {
    source: 'github',
    kind: 'page_read',
    id: `gh-repo-${owner}-${repo}`,
    title: `${meta.full_name || `${owner}/${repo}`}${meta.description ? ` — ${clipText(meta.description, 90)}` : ''}`,
    author: meta.owner?.login || owner,
    published_at: toIsoTime(meta.pushed_at || meta.updated_at || meta.created_at),
    url,
    snippet: clipText(readme || meta.description || header, 2500),
    full_text: text.slice(0, 12_000),
    metrics: {
      chars: text.length,
      stars: meta.stargazers_count ?? 0,
      forks: meta.forks_count ?? 0,
      via: readme ? 'github_api' : 'github_api_meta',
    },
    signal_role: 'primary_or_launch',
  };
}

/**
 * Extract <title> + meta/OG description from an HTML shell (used when a page is
 * JS-rendered / Cloudflare-protected and yields no readable body text).
 */
export function extractHtmlMeta(html, fallbackUrl = '') {
  const s = String(html || '');
  const pick = (re) => {
    const m = s.match(re);
    return m ? decodeEntities(m[1]).trim() : '';
  };
  const title =
    pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    pick(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ||
    pick(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i) ||
    pick(/<title[^>]*>([\s\S]*?)<\/title>/i) ||
    fallbackUrl;
  const description =
    pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
    pick(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i) ||
    pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    pick(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
    pick(/<meta[^>]+name=["']twitter:description["'][^>]+content=["']([^"']+)["']/i) ||
    '';
  const siteName = pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
  return { title: decodeEntities(stripHtml(title)).slice(0, 200), description: description.slice(0, 800), siteName };
}

function looksLikeJsShell(html) {
  const s = String(html || '');
  if (/cf-browser-verification|challenge-platform|Just a moment\.\.\.|Attention Required! \| Cloudflare|Enable JavaScript and cookies to continue/i.test(s)) return true;
  if (/<noscript>[\s\S]*?(enable javascript|javascript is required)/i.test(s)) return true;
  return false;
}

/**
 * Clean text extraction for any public URL:
 *   0) github.com URLs → GitHub API (README + repo metadata, raw blobs, issue/PR bodies)
 *   1) Fast direct HTML fetch + readable text extractor (no external proxy timeout in mainland China)
 *   2) Jina Reader (`r.jina.ai`) fallback if direct fetch fails, is Cloudflare/JS-shell blocked, or yields < 250 chars
 *   3) HTML <meta>/OG description fallback (never a bare error when the page has a real title/description)
 */
export async function readUrl(url) {
  const host = (() => { try { return new URL(url).hostname; } catch { return 'web'; } })();

  // GitHub URLs: use the API instead of scraping JS-heavy HTML (or failing outright)
  const ghTarget = parseGithubReadTarget(url);
  if (ghTarget) {
    try {
      return await readGithubViaApi(url, ghTarget);
    } catch {
      // Fall through to generic extractor (e.g. private repo / rate limit / gist-like path)
    }
  }

  // WeChat Official Account articles (mp.weixin.qq.com) have dedicated clean parser
  if (/^https?:\/\/mp\.weixin\.qq\.com\//i.test(url)) {
    try {
      const { fetchWechatMpArticle } = await import('./wechat-mp.mjs');
      const article = await fetchWechatMpArticle(url);
      return {
        ...article,
        kind: 'page_read',
      };
    } catch {
      // Fall through to generic extractor
    }
  }

  // Step 1: Direct fetch first (fast, reliable on domestic & GitHub/news pages)
  let htmlMeta = null; // captured so JS-shell / Cloudflare pages can still yield a real title+description
  let shellBlocked = false;
  let directErr = null;
  try {
    const res = await fetchWithTimeout(url, {
      timeoutMs: 6000,
      headers: BROWSER_HEADERS,
    });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      const raw = await res.text();
      if (ct.includes('text/plain') || ct.includes('markdown') || ct.includes('json')) {
        return {
          source: 'web',
          kind: 'page_read',
          id: `direct-${Buffer.from(url).toString('base64url').slice(0, 12)}`,
          title: url,
          author: host,
          published_at: new Date().toISOString(),
          url,
          snippet: clipText(raw, 2500),
          full_text: raw.slice(0, 12_000),
          metrics: { chars: raw.length, via: 'direct' },
          signal_role: 'primary_or_launch',
        };
      }
      const { title, text } = extractReadableFromHtml(raw, url);
      if (text.length >= 250 && !looksLikeJsShell(raw)) {
        return {
          source: 'web',
          kind: 'page_read',
          id: `direct-${Buffer.from(url).toString('base64url').slice(0, 12)}`,
          title,
          author: host,
          published_at: new Date().toISOString(),
          url,
          snippet: clipText(text, 2500),
          full_text: text.slice(0, 12_000),
          metrics: { chars: text.length, via: 'direct_html' },
          signal_role: 'primary_or_launch',
        };
      }
      // JS-rendered / Cloudflare challenge shell: keep meta for the last-resort fallback
      htmlMeta = extractHtmlMeta(raw, url);
      shellBlocked = looksLikeJsShell(raw) || text.length < 250;
    } else {
      directErr = `HTTP ${res.status}`;
    }
  } catch (err) {
    directErr = err.message || 'fetch failed';
  }

  // Step 2: Jina Reader fallback (handles JS-rendered pages when reachable)
  const jinaKey = getSetting('JINA_API_KEY', 'jinaApiKey');
  const headers = { Accept: 'text/plain' };
  if (jinaKey) headers.Authorization = `Bearer ${jinaKey}`;
  let jinaErr = null;

  if (!shellBlocked || htmlMeta) {
    try {
      const md = await fetchText(`https://r.jina.ai/${url}`, { headers, timeoutMs: 8000 });
      const titleMatch = md.match(/^Title:\s*(.+)$/m);
      if (md && md.trim().length >= 80) {
        return {
          source: 'web',
          kind: 'page_read',
          id: `jina-${Buffer.from(url).toString('base64url').slice(0, 12)}`,
          title: titleMatch ? titleMatch[1].trim() : (htmlMeta?.title || url),
          author: host,
          published_at: new Date().toISOString(),
          url,
          snippet: clipText(md, 2500),
          full_text: md.slice(0, 12_000),
          metrics: { chars: md.length, via: 'jina' },
          signal_role: 'primary_or_launch',
        };
      }
    } catch (err) {
      jinaErr = err.message;
    }
  }

  // Step 3: Meta/OG fallback — JS or Cloudflare pages often still expose a real
  // title + description in the HTML shell (better than a bare error record).
  if (htmlMeta && (htmlMeta.title || htmlMeta.description)) {
    const text = [htmlMeta.title, htmlMeta.description].filter(Boolean).join('\n\n');
    if (text.length >= 20) {
      return {
        source: 'web',
        kind: 'page_read',
        id: `meta-${Buffer.from(url).toString('base64url').slice(0, 12)}`,
        title: htmlMeta.title || url,
        author: htmlMeta.siteName || host,
        published_at: new Date().toISOString(),
        url,
        snippet: clipText(text, 2500),
        full_text: text.slice(0, 12_000),
        metrics: { chars: text.length, via: 'html_meta', js_shell: shellBlocked },
        signal_role: 'web_context',
        partial: true,
        note: 'Only HTML <meta>/OG title+description were extractable (JS-rendered or bot-protected page). Verify details at the source URL.',
      };
    }
  }

  return {
    source: 'web',
    kind: 'page_read_error',
    id: `url-err-${Date.now()}`,
    title: url,
    author: host,
    published_at: null,
    url,
    snippet: `Failed to read URL (direct${directErr ? `: ${directErr}` : ''}${jinaErr ? `; Jina: ${jinaErr}` : '; Jina: no readable text'}): ${directErr || jinaErr || 'empty page'}`,
    metrics: {},
    signal_role: 'error',
  };
}
