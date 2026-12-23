/**
 * Whois Identity & Receipts Probe:
 * Concurrent lookup across GitHub (profile + repos + commit .patch real emails),
 * Semantic Scholar + ArXiv (real academic track record), HN mentions,
 * and the Public Reputation (风评) engine — public reception with clickable receipts.
 */

import * as github from './providers/github.mjs';
import * as arxiv from './providers/arxiv.mjs';
import * as hn from './providers/hn.mjs';
import { runReputation } from './reputation.mjs';

export async function runWhois(target, opts = {}) {
  const startedAt = Date.now();
  const cleaned = String(target || '').trim();
  const looksLikeGithub = /github\.com\/|^@?[A-Za-z0-9-]+(\/[A-Za-z0-9_.-]+)?$/i.test(cleaned);
  const includeReputation = opts.reputation !== false && opts.includeReputation !== false;

  const [ghRes, acadRes, hnRes, repRes] = await Promise.allSettled([
    looksLikeGithub ? github.probeIdentity(cleaned) : Promise.resolve(null),
    arxiv.probeAuthor(cleaned.replace(/^@/, '').split('/').pop()),
    hn.search(cleaned.replace(/^@/, ''), { limit: 6 }),
    includeReputation ? runReputation(cleaned, opts.reputationOptions || {}) : Promise.resolve(null),
  ]);

  return {
    schema: 'wind.whois.v1',
    target: cleaned,
    probed_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    github: ghRes.status === 'fulfilled' ? ghRes.value : { error: ghRes.reason?.message },
    academic: acadRes.status === 'fulfilled' ? acadRes.value : { error: acadRes.reason?.message },
    hn_mentions: hnRes.status === 'fulfilled' ? hnRes.value : [],
    reputation: includeReputation
      ? repRes.status === 'fulfilled'
        ? repRes.value
        : { error: repRes.reason?.message }
      : null,
  };
}
