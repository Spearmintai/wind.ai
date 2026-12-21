/**
 * Whois Identity & Receipts Probe:
 * Concurrent lookup across GitHub (profile + repos + commit .patch real emails),
 * Semantic Scholar + ArXiv (real academic track record), and HN mentions.
 */

import * as github from './providers/github.mjs';
import * as arxiv from './providers/arxiv.mjs';
import * as hn from './providers/hn.mjs';

export async function runWhois(target) {
  const startedAt = Date.now();
  const cleaned = String(target || '').trim();
  const looksLikeGithub = /github\.com\/|^@?[A-Za-z0-9-]+(\/[A-Za-z0-9_.-]+)?$/i.test(cleaned);

  const [ghRes, acadRes, hnRes] = await Promise.allSettled([
    looksLikeGithub ? github.probeIdentity(cleaned) : Promise.resolve(null),
    arxiv.probeAuthor(cleaned.replace(/^@/, '').split('/').pop()),
    hn.search(cleaned.replace(/^@/, ''), { limit: 6 }),
  ]);

  return {
    schema: 'wind.whois.v1',
    target: cleaned,
    probed_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    github: ghRes.status === 'fulfilled' ? ghRes.value : { error: ghRes.reason?.message },
    academic: acadRes.status === 'fulfilled' ? acadRes.value : { error: acadRes.reason?.message },
    hn_mentions: hnRes.status === 'fulfilled' ? hnRes.value : [],
  };
}
