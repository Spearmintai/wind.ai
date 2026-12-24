/**
 * Academic live provider: ArXiv Atom API + Semantic Scholar.
 * Zero auth required — uses precision AND queries + relevance filtering so multi-word
 * queries like "Junhan Sun JEPA" never pollute results with unrelated astrophysics papers.
 */

import { fetchText, fetchJson, toIsoTime, clipText } from '../utils.mjs';

export const name = 'arxiv';
export const label = 'ArXiv + Semantic Scholar (Papers & Prior Art)';
export const requiresAuth = false;

function extractTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function extractAllTags(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1].replace(/\s+/g, ' ').trim());
  }
  return out;
}

function extractCategories(entryXml) {
  const cats = [];
  for (const m of entryXml.matchAll(/<category[^>]+term="([^"]+)"/gi)) {
    cats.push(m[1]);
  }
  return cats;
}

/**
 * Build a precise ArXiv search_query string from free-text input.
 * - Direct arXiv IDs (e.g. 2611.21596) query id_list directly.
 * - Multi-word ASCII queries join tokens with AND (`all:foo AND all:bar`) so "Junhan Sun JEPA"
 *   does not match astrophysics papers containing only the word "Sun".
 * - Mixed CJK + ASCII queries extract the ASCII technical terms (ArXiv is English-only).
 */
export function buildArxivQuery(rawQuery) {
  const trimmed = String(rawQuery || '').trim();
  const idMatch = trimmed.match(/\b(\d{4}\.\d{4,5})(?:v\d+)?\b/);
  if (idMatch) {
    return { mode: 'id', id: idMatch[1], query: `id:${idMatch[1]}` };
  }

  // Respect explicit ArXiv field prefixes like au:"..." or cat:cs.AI
  if (/^(?:au|ti|abs|cat|all):/i.test(trimmed)) {
    return { mode: 'raw', query: trimmed };
  }

  // Strip CJK for ArXiv (ArXiv indexes English metadata)
  const ascii = trimmed.replace(/[\u4e00-\u9fff]+/g, ' ').replace(/[^\w.\-\s"]/g, ' ').trim();
  if (!ascii) return null;

  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'how', 'why', 'into', 'about']);
  const tokens = ascii
    .split(/\s+/)
    .map((t) => t.replace(/^["']|["']$/g, ''))
    .filter((t) => t.length >= 2 && !stop.has(t.toLowerCase()));

  if (tokens.length === 0) return null;
  if (tokens.length === 1) {
    return { mode: 'search', query: `all:${tokens[0]}`, tokens };
  }

  // Put technical/all-caps/long tokens first and require AND across top 4 tokens
  const prioritized = [...tokens].sort((a, b) => {
    const aTech = /^[A-Z0-9\-]{2,}$/.test(a) ? 2 : a.length > 5 ? 1 : 0;
    const bTech = /^[A-Z0-9\-]{2,}$/.test(b) ? 2 : b.length > 5 ? 1 : 0;
    return bTech - aTech;
  }).slice(0, 4);

  return {
    mode: 'search',
    query: prioritized.map((t) => `all:${t}`).join(' AND '),
    fallbackQuery: `all:${prioritized[0]}`,
    tokens: prioritized,
  };
}

function arxivYmdHm(ms, endOfDay = false) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}${endOfDay ? '2359' : '0000'}`;
}

/**
 * Time-truncated ArXiv query: `submittedDate:[YYYYMMDDHHMM TO YYYYMMDDHHMM]` (UTC).
 */
export function buildArxivDateFilter(range) {
  if (!range) return '';
  const startMs = range.start_ms ?? Date.parse(range.start_iso || range.start || '');
  const endMs = range.end_ms ?? Date.parse(range.end_iso || range.end || '');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '';
  return `submittedDate:[${arxivYmdHm(startMs)} TO ${arxivYmdHm(endMs, true)}]`;
}

export function parseArxivAtom(xml) {
  const entries = String(xml || '').split(/<entry>/i).slice(1);
  const items = [];
  for (const raw of entries) {
    const entry = raw.split(/<\/entry>/i)[0] || '';
    const idUrl = extractTag(entry, 'id');
    const title = extractTag(entry, 'title');
    const summary = extractTag(entry, 'summary');
    const published = extractTag(entry, 'published');
    const authors = extractAllTags(entry, 'name');
    const categories = extractCategories(entry);
    const arxivId = idUrl.split('/abs/').pop() || idUrl;
    if (!title) continue;
    items.push({
      source: 'arxiv',
      kind: 'paper',
      id: `arxiv-${arxivId}`,
      title,
      author: authors.slice(0, 5).join(', ') + (authors.length > 5 ? ` +${authors.length - 5}` : ''),
      published_at: toIsoTime(published),
      url: idUrl,
      snippet: clipText(summary, 550),
      metrics: {
        arxiv_id: arxivId,
        author_count: authors.length,
        categories: categories.slice(0, 4),
      },
      signal_role: 'academic_primary',
    });
  }
  return items;
}

/**
 * Filter out obvious cross-domain false positives (e.g. astro-ph "Sun" papers for AI queries).
 */
export function filterArxivRelevance(items, tokens = []) {
  if (!tokens || tokens.length === 0) return items;
  const lowerTokens = tokens.map((t) => t.toLowerCase());
  const hasAiTechToken = lowerTokens.some((t) =>
    /^(jepa|llm|vla|rag|mcp|rl|sft|moe|lora|diffusion|transformer|agent|world|robotics|deepseek|openai|claude|gemini|cuda|kernel|benchmark|sadl|intact)$/i.test(t)
  );

  return items.filter((item) => {
    const text = `${item.title} ${item.author} ${item.snippet}`.toLowerCase();
    const cats = (item.metrics?.categories || []).join(' ').toLowerCase();
    if (hasAiTechToken && /^(astro-ph|hep-|nucl-|gr-qc|cond-mat)/.test(cats)) {
      return false;
    }
    const hits = lowerTokens.filter((t) => text.includes(t)).length;
    return hits >= Math.min(lowerTokens.length, lowerTokens.length >= 2 ? 2 : 1) ||
      (hasAiTechToken && lowerTokens.some((t) => t.length >= 4 && text.includes(t)));
  });
}

async function fetchArxivFeed(url) {
  const xml = await fetchText(url, {
    timeoutMs: 15000, // export.arxiv.org is routinely slow (5–13s) from CN/global networks
    headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
  });
  return parseArxivAtom(xml);
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 8, 20);
  const built = buildArxivQuery(query);
  if (!built) return [];

  const arxivMax = Math.ceil(limit * 0.75);
  const dateFilter = buildArxivDateFilter(opts.dateRange);
  const withDate = (q) => (dateFilter ? `${q} AND ${dateFilter}` : q);
  const arxivTask = (async () => {
    if (built.mode === 'id') {
      return fetchArxivFeed(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(built.id)}`);
    }
    const primary = await fetchArxivFeed(
      `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(withDate(built.query))}&start=0&max_results=${arxivMax}&sortBy=submittedDate&sortOrder=descending`
    );
    if (primary.length > 0 || !built.fallbackQuery) {
      return filterArxivRelevance(primary, built.tokens);
    }
    // Fallback to primary technical token (e.g. "JEPA") if full AND was too strict
    const fallback = await fetchArxivFeed(
      `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(withDate(built.fallbackQuery))}&start=0&max_results=${arxivMax}&sortBy=submittedDate&sortOrder=descending`
    );
    return filterArxivRelevance(fallback, [built.tokens[0]]);
  })();

  // Semantic Scholar free-text query: strip arXiv field prefixes / CJK / quotes (S2 has no
  // submittedDate range operator → skip it for time-truncated queries).
  const s2Query = String(query || '')
    .replace(/\b(?:au|ti|abs|cat|all):/gi, ' ')
    .replace(/[\u4e00-\u9fff]+/g, ' ')
    .replace(/["'“”‘’()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const s2Task = dateFilter || !s2Query ? Promise.resolve(null) : fetchJson(
    `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(s2Query)}&limit=${Math.ceil(limit * 0.5)}&fields=paperId,title,authors,year,citationCount,publicationDate,url,abstract,venue`,
    { timeoutMs: 7000 }
  );

  const [arxivRes, s2Res] = await Promise.allSettled([arxivTask, s2Task]);
  const items = [];

  if (arxivRes.status === 'fulfilled') {
    items.push(...arxivRes.value);
  }

  if (s2Res.status === 'fulfilled' && Array.isArray(s2Res.value?.data)) {
    const seenTitles = new Set(items.map((x) => x.title.toLowerCase()));
    for (const p of s2Res.value.data) {
      if (!p.title || seenTitles.has(p.title.toLowerCase())) continue;
      seenTitles.add(p.title.toLowerCase());
      items.push({
        source: 'semantic_scholar',
        kind: 'paper',
        id: `s2-${p.paperId || p.title}`,
        title: p.title,
        author: (p.authors || []).slice(0, 5).map((a) => a.name).join(', '),
        published_at: toIsoTime(p.publicationDate || (p.year ? `${p.year}-01-01` : null)),
        url: p.url || (p.paperId ? `https://www.semanticscholar.org/paper/${p.paperId}` : `https://www.semanticscholar.org/search?q=${encodeURIComponent(p.title)}`),
        snippet: clipText(p.abstract || '', 550),
        metrics: {
          citations: p.citationCount ?? 0,
          venue: p.venue || null,
          year: p.year || null,
        },
        signal_role: 'academic_prior_art',
      });
    }
  }

  return items.slice(0, limit);
}

/**
 * Fetch latest CS/AI papers on ArXiv for `wind hot`.
 */
export async function fetchRecentAiPapers(limit = 6) {
  return fetchArxivFeed(
    `https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.LG+OR+cat:cs.CL+OR+cat:cs.RO&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`
  );
}

/**
 * Probe an academic author on Semantic Scholar + ArXiv.
 */
export async function probeAuthor(authorName) {
  const enc = encodeURIComponent(authorName);
  const out = {
    source: 'academic',
    query: authorName,
    authors: [],
    recent_arxiv: [],
    errors: [],
  };

  try {
    const data = await fetchJson(
      `https://api.semanticscholar.org/graph/v1/author/search?query=${enc}&limit=3&fields=name,affiliations,paperCount,citationCount,hIndex,homepage,url,papers.title,papers.year,papers.citationCount,papers.venue`,
      { timeoutMs: 8000 }
    );
    if (Array.isArray(data?.data)) {
      out.authors = data.data.map((a) => ({
        name: a.name,
        affiliations: a.affiliations || [],
        paper_count: a.paperCount ?? 0,
        citations: a.citationCount ?? 0,
        h_index: a.hIndex ?? 0,
        homepage: a.homepage || null,
        url: a.url,
        top_papers: (a.papers || [])
          .sort((x, y) => (y.citationCount || 0) - (x.citationCount || 0))
          .slice(0, 5)
          .map((p) => ({ title: p.title, year: p.year, citations: p.citationCount, venue: p.venue })),
      }));
    }
  } catch (err) {
    out.errors.push(`semantic_scholar: ${err.message}`);
  }

  try {
    const papers = await search(`au:"${authorName}"`, { limit: 5 });
    out.recent_arxiv = papers.filter((p) => p.source === 'arxiv').slice(0, 5);
  } catch (err) {
    out.errors.push(`arxiv: ${err.message}`);
  }

  return out;
}
