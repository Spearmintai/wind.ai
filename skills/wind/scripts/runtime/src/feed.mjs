/**
 * ByteDance-Style Personalized "For You" Discovery Feed (`src/feed.mjs`)
 *
 * Powers `wind feed` & `wind brief`:
 *   1. Learns passive interests from your recent Chrome/Edge browsing titles (opt-out with --no-learn)
 *   2. Pulls live candidates concurrently from:
 *        - `wind hot` (HN controversies, GitHub ★/hr surges, ArXiv fresh, Zhihu/CN tech pulse, Weibo Hot if TikHub set)
 *        - Top watched user topics across HN, GitHub, Web, plus X & Xiaohongshu when API keys are set
 *   3. Runs Cross-Source Resonance clustering + ByteDance-style Explore/Exploit ranking
 *   4. Persists signals into World Ledger (`ledger.sqlite`) & optionally writes daily Markdown briefing
 */

import fs from 'node:fs';
import path from 'node:path';
import { runHot } from './hot.mjs';
import * as hn from './providers/hn.mjs';
import * as github from './providers/github.mjs';
import * as web from './providers/web.mjs';
import * as x from './providers/x.mjs';
import * as xhs from './providers/xhs.mjs';
import * as wechat from './providers/wechat-mp.mjs';
import { readBrowserHistory } from './providers/local.mjs';
import {
  loadInterestProfile,
  learnFromBrowserHistory,
  rankForYouFeed,
} from './recommender.mjs';
import { formatBriefingMarkdown } from './notifier.mjs';
import { openLedger } from './ledger.mjs';
import { ensureWindHome, getWindHome } from './utils.mjs';

export async function runFeed(opts = {}) {
  const startedAt = Date.now();
  const hours = Number(opts.hours) || 24;
  const limit = Number(opts.limit) || 12;
  const learnHistory = opts.learnHistory !== false;

  let profile = loadInterestProfile(opts.profilePath || null);

  // Passive day-1 personalization from local browser history
  if (learnHistory) {
    try {
      const hist = await readBrowserHistory({ hours: 72, limit: 40 });
      if (hist.length > 0) {
        profile = learnFromBrowserHistory(hist, opts.profilePath || null);
      }
    } catch {
      // Never block feed if browser history is unavailable
    }
  }

  // Merge ad-hoc topics if user passed --topics "openai,jepa"
  const extraTopics = Array.isArray(opts.topics)
    ? opts.topics
    : String(opts.topics || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extraTopics.length > 0) {
    profile = {
      ...profile,
      topics: { ...profile.topics },
    };
    for (const t of extraTopics) {
      profile.topics[t.toLowerCase()] = Math.max(Number(profile.topics[t.toLowerCase()] || 0), 2.2);
    }
  }

  // Select top 3 highest-weighted topics to actively hunt across live streams
  const activeTopics = Object.entries(profile.topics || {})
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 3)
    .map(([t]) => t);

  const tasks = [
    runHot({ hours, top: 14 }).then((r) => r.top || []).catch(() => []),
  ];

  // Add Weibo Hot Search board automatically if TikHub key is configured
  if (xhs.isConfigured()) {
    tasks.push(xhs.fetchWeiboHot({ limit: 8 }).catch(() => []));
  }

  // Add subscribed RSS/WeChat feeds (WeWe-RSS 公众号转 RSS + blogs) if any are configured
  tasks.push(wechat.fetchSubscribedFeeds({ limit: 8 }).catch(() => []));

  // Pull targeted topic streams concurrently
  for (const topic of activeTopics) {
    tasks.push(hn.search(topic, { limit: 4, since: `${hours}h` }).catch(() => []));
    tasks.push(github.search(topic, { limit: 3 }).catch(() => []));
    tasks.push(web.search(topic, { limit: 4 }).catch(() => []));
    if (x.isConfigured()) {
      tasks.push(x.search(topic, { limit: 4 }).catch(() => []));
    }
    if (xhs.isConfigured()) {
      tasks.push(xhs.search(topic, { limit: 4 }).catch(() => []));
    }
  }

  const results = await Promise.all(tasks);
  const rawCandidates = [];
  const seenUrls = new Set();

  for (const list of results) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.title) continue;
      const key = String(item.url || item.title).toLowerCase().replace(/\/+$/, '');
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      rawCandidates.push(item);
    }
  }

  const ranked = rankForYouFeed(rawCandidates, profile, { limit });

  // Persist into World Ledger asynchronously (non-fatal)
  if (!opts.noLedger) {
    try {
      const ledger = await openLedger();
      if (ledger) {
        ledger.upsertSignals(ranked.items);
        ledger.close();
      }
    } catch {}
  }

  return {
    schema: 'wind.feed.v1',
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    window_hours: hours,
    active_topics: activeTopics,
    muted_topics: profile.muted || [],
    candidate_count: rawCandidates.length,
    resonant_clusters: ranked.resonant_clusters,
    items: ranked.items,
  };
}

export function saveDailyBriefing(feedReport, { outDir = null, lang = 'zh' } = {}) {
  const dir = outDir ? path.resolve(outDir) : path.join(ensureWindHome(), 'briefings');
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const filePath = path.join(dir, `${stamp}.md`);
  const markdown = formatBriefingMarkdown(feedReport, { lang });
  fs.writeFileSync(filePath, markdown + '\n', 'utf8');
  return { path: filePath, markdown };
}
