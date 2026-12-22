/**
 * ByteDance-Style Personalized Interest & Cross-Source Resonance Recommender (`src/recommender.mjs`)
 *
 * Powers Wind's proactive discovery engine (`wind feed` & `wind watch`):
 *  - Stores explicit topic subscriptions (`topics`), muted topics (`muted`),
 *    auto-learned browsing weights (`auto_learned`), and seen URLs in `~/.wind/interests.json`
 *  - Automatically learns user interests from local Chrome/Edge browsing titles
 *  - Detects Cross-Source Resonance (when a story simultaneously hits 2+ platforms:
 *    e.g. HN + GitHub, HN + Zhihu, X + ArXiv) and shoots it to the top of the feed
 *  - Applies Explore/Exploit diversity re-ranking so the feed never becomes a single-source echo chamber
 */

import fs from 'node:fs';
import path from 'node:path';
import { getWindHome, ensureWindHome, readJsonFile } from './utils.mjs';

const DEFAULT_TOPICS = {
  ai: 1.4,
  llm: 1.3,
  agent: 1.3,
  openai: 1.2,
  claude: 1.2,
  github: 1.1,
  deepseek: 1.2,
  开源: 1.2,
  大模型: 1.2,
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'how', 'why', 'into', 'about',
  'your', 'have', 'will', 'just', 'more', 'new', 'you', 'are', 'not', 'but', 'all', 'can',
  'out', 'has', 'was', 'were', 'been', 'they', 'their', 'http', 'https', 'www', 'com', 'org',
  'net', 'html', 'page', 'home', 'login', 'search', 'index', 'google', 'bing', 'baidu', 'github',
  'show', 'ask', 'launch', 'using', 'make', 'build', 'after', 'over', 'first', 'most', 'very',
  '如何', '评价', '什么', '为什么', '怎么', '最新', '今天', '一个', '我们', '他们', '这个', '那个',
  '搜索', '百度', '知乎', '微博', '新闻', '首页', '视频', '图片', '下载', '官方',
]);

export function getInterestsPath(customPath = null) {
  if (customPath) return path.resolve(customPath);
  ensureWindHome();
  return path.join(getWindHome(), 'interests.json');
}

export function loadInterestProfile(customPath = null) {
  const filePath = getInterestsPath(customPath);
  if (!fs.existsSync(filePath)) {
    return {
      schema: 'wind.interests.v1',
      topics: { ...DEFAULT_TOPICS },
      muted: [],
      auto_learned: {},
      seen_urls: {},
      updated_at: new Date().toISOString(),
    };
  }
  try {
    const raw = readJsonFile(filePath);
    return {
      schema: 'wind.interests.v1',
      topics: raw.topics && typeof raw.topics === 'object' ? raw.topics : { ...DEFAULT_TOPICS },
      muted: Array.isArray(raw.muted) ? raw.muted : [],
      auto_learned: raw.auto_learned && typeof raw.auto_learned === 'object' ? raw.auto_learned : {},
      seen_urls: raw.seen_urls && typeof raw.seen_urls === 'object' ? raw.seen_urls : {},
      updated_at: raw.updated_at || new Date().toISOString(),
    };
  } catch {
    return {
      schema: 'wind.interests.v1',
      topics: { ...DEFAULT_TOPICS },
      muted: [],
      auto_learned: {},
      seen_urls: {},
      updated_at: new Date().toISOString(),
    };
  }
}

export function saveInterestProfile(profile, customPath = null) {
  const filePath = getInterestsPath(customPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const next = {
    ...profile,
    schema: 'wind.interests.v1',
    updated_at: new Date().toISOString(),
  };
  // Prune seen_urls if huge (> 2000)
  const seenKeys = Object.keys(next.seen_urls || {});
  if (seenKeys.length > 2000) {
    const trimmed = {};
    for (const k of seenKeys.slice(-1200)) trimmed[k] = next.seen_urls[k];
    next.seen_urls = trimmed;
  }
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

/**
 * Extract meaningful EN + CJK topic tokens from a title/text.
 */
export function extractTopicTokens(text) {
  const raw = String(text || '').toLowerCase();
  const tokens = new Set();

  // ASCII technical tokens (including hyphenated like gpt-ada, deepseek-r1)
  for (const m of raw.matchAll(/[a-z][a-z0-9-]{2,24}/g)) {
    const t = m[0].replace(/^-+|-+$/g, '');
    if (t.length >= 3 && !STOPWORDS.has(t)) tokens.add(t);
  }

  // CJK segments (extract 2-4 char compounds)
  for (const m of raw.matchAll(/[\u4e00-\u9fff]{2,8}/g)) {
    const seg = m[0];
    if (seg.length <= 4 && !STOPWORDS.has(seg)) {
      tokens.add(seg);
    } else if (seg.length > 4) {
      const head = seg.slice(0, 2);
      const tail = seg.slice(-2);
      if (!STOPWORDS.has(head)) tokens.add(head);
      if (!STOPWORDS.has(tail)) tokens.add(tail);
    }
  }

  return [...tokens];
}

export function addTopic(topic, weight = 1.8, customPath = null) {
  const key = String(topic || '').trim().toLowerCase();
  if (!key) return loadInterestProfile(customPath);
  const profile = loadInterestProfile(customPath);
  profile.topics[key] = Number(Math.max(0.5, Math.min(5, Number(weight) || 1.8)).toFixed(2));
  profile.muted = profile.muted.filter((m) => m !== key);
  return saveInterestProfile(profile, customPath);
}

export function removeTopic(topic, customPath = null) {
  const key = String(topic || '').trim().toLowerCase();
  const profile = loadInterestProfile(customPath);
  delete profile.topics[key];
  delete profile.auto_learned[key];
  return saveInterestProfile(profile, customPath);
}

export function muteTopic(topic, customPath = null) {
  const key = String(topic || '').trim().toLowerCase();
  if (!key) return loadInterestProfile(customPath);
  const profile = loadInterestProfile(customPath);
  if (!profile.muted.includes(key)) profile.muted.push(key);
  delete profile.topics[key];
  delete profile.auto_learned[key];
  return saveInterestProfile(profile, customPath);
}

/**
 * Record user like / mute / click feedback on a feed item to train the interest profile.
 */
export function recordFeedback(item, action = 'like', customPath = null) {
  const profile = loadInterestProfile(customPath);
  const tokens = extractTopicTokens(`${item?.title || ''} ${(item?.tags || []).join(' ')}`).slice(0, 5);

  if (action === 'like' || action === 'click') {
    const step = action === 'like' ? 0.5 : 0.2;
    for (const t of tokens) {
      const cur = Number(profile.topics[t] ?? profile.auto_learned[t] ?? 0.8);
      profile.topics[t] = Number(Math.min(5, cur + step).toFixed(2));
    }
  } else if (action === 'mute') {
    for (const t of tokens.slice(0, 3)) {
      if (!profile.muted.includes(t)) profile.muted.push(t);
      delete profile.topics[t];
      delete profile.auto_learned[t];
    }
  }

  if (item?.url) {
    profile.seen_urls[item.url.toLowerCase()] = new Date().toISOString();
  }
  return saveInterestProfile(profile, customPath);
}

/**
 * Mine recent local Chrome/Edge browsing titles to auto-learn passive interest weights.
 */
export function learnFromBrowserHistory(historyItems = [], customPath = null) {
  const profile = loadInterestProfile(customPath);
  if (!Array.isArray(historyItems) || historyItems.length === 0) return profile;

  const freq = new Map();
  for (const h of historyItems) {
    const tokens = extractTopicTokens(h.title || '');
    for (const t of tokens) {
      if (profile.muted.includes(t)) continue;
      freq.set(t, (freq.get(t) || 0) + 1);
    }
  }

  const topLearned = [...freq.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25);

  for (const [token, count] of topLearned) {
    const score = Number(Math.min(2.2, 0.4 + Math.log1p(count) * 0.55).toFixed(2));
    profile.auto_learned[token] = Math.max(Number(profile.auto_learned[token] || 0), score);
  }

  return saveInterestProfile(profile, customPath);
}

/**
 * Cross-Source Resonance Detector:
 * Clusters stories sharing key entities/tokens across 2+ distinct platforms (e.g. HN + GitHub + Zhihu).
 */
export function detectCrossSourceResonance(candidates = []) {
  const tokenToSources = new Map();
  const itemTokens = candidates.map((item) => {
    const toks = extractTopicTokens(`${item.title || ''} ${item.why_hot || item.snippet || ''}`).filter((t) => t.length >= 3);
    const src = String(item.source || 'web').toLowerCase();
    for (const t of toks) {
      if (!tokenToSources.has(t)) tokenToSources.set(t, new Set());
      tokenToSources.get(t).add(src);
    }
    return toks;
  });

  const clusters = new Map();

  const enriched = candidates.map((item, idx) => {
    const toks = itemTokens[idx];
    let bestToken = null;
    let bestSources = new Set([String(item.source || 'web').toLowerCase()]);

    for (const t of toks) {
      const srcs = tokenToSources.get(t);
      if (srcs && srcs.size > bestSources.size) {
        bestSources = srcs;
        bestToken = t;
      }
    }

    const sourcesArr = [...bestSources];
    const resonance = {
      count: sourcesArr.length,
      sources: sourcesArr,
      cluster_key: sourcesArr.length >= 2 ? bestToken : null,
    };

    if (resonance.count >= 2 && bestToken) {
      if (!clusters.has(bestToken)) {
        clusters.set(bestToken, {
          cluster_key: bestToken,
          sources: sourcesArr,
          count: sourcesArr.length,
          titles: [],
        });
      }
      clusters.get(bestToken).titles.push(item.title);
    }

    return { ...item, resonance };
  });

  const resonantClusters = [...clusters.values()]
    .sort((a, b) => b.count - a.count || b.titles.length - a.titles.length)
    .slice(0, 8);

  return { items: enriched, resonant_clusters: resonantClusters };
}

/**
 * ByteDance-Style "For You" Ranking + Explore/Exploit Diversity Re-ranker.
 */
export function rankForYouFeed(candidates = [], profileInput = null, opts = {}) {
  const profile = profileInput || loadInterestProfile();
  const limit = Number(opts.limit) || 12;
  const explorationRate = Number(opts.explorationRate ?? 0.18);
  const nowMs = Number(opts.nowMs) || Date.now();

  const { items: withResonance, resonant_clusters } = detectCrossSourceResonance(candidates);
  const mutedSet = new Set((profile.muted || []).map((m) => m.toLowerCase()));
  const explicitTopics = Object.entries(profile.topics || {});
  const autoTopics = Object.entries(profile.auto_learned || {});

  const scored = [];
  for (const item of withResonance) {
    const haystack = `${item.title || ''} ${item.why_hot || ''} ${item.snippet || ''} ${item.url || ''}`.toLowerCase();

    // Hard mute filter
    let mutedHit = null;
    for (const m of mutedSet) {
      if (m && haystack.includes(m)) {
        mutedHit = m;
        break;
      }
    }
    if (mutedHit) continue;

    const reasons = [];
    let interestScore = 0.25; // baseline discovery score

    for (const [topic, weight] of explicitTopics) {
      if (topic && haystack.includes(topic.toLowerCase())) {
        interestScore += Number(weight) || 1.0;
        if (reasons.length < 3) reasons.push(`Matches watched topic: ${topic}`);
      }
    }
    for (const [topic, weight] of autoTopics) {
      if (topic && !profile.topics?.[topic] && haystack.includes(topic.toLowerCase())) {
        interestScore += (Number(weight) || 0.5) * 0.6;
        if (reasons.length < 3) reasons.push(`Learned from browsing: ${topic}`);
      }
    }

    const resCount = item.resonance?.count || 1;
    const resonanceBoost = 1 + 0.55 * (resCount - 1);
    if (resCount >= 2) {
      reasons.unshift(`Cross-source resonance (${item.resonance.sources.join(' + ')})`);
    }

    const rawHeat = Number(item.heat_score || 0);
    const heatNorm = rawHeat > 0 ? Math.min(3.5, Math.log1p(rawHeat) * 1.4) : 1.0;
    if (item.metrics?.controversy_ratio >= 0.75) {
      reasons.push(`Active controversy (${item.metrics.controversy_ratio}x comments/pts)`);
    }

    let freshness = 0.55;
    if (item.published_at) {
      const ageH = Math.max(0, (nowMs - Date.parse(item.published_at)) / 3_600_000);
      freshness = Math.exp(-ageH / 30);
    }

    const seenPenalty = item.url && profile.seen_urls?.[item.url.toLowerCase()] ? 0.55 : 1.0;
    const total = Number(((interestScore * 0.45 + heatNorm * 0.35 + freshness * 1.2) * resonanceBoost * seenPenalty).toFixed(3));

    if (reasons.length === 0) reasons.push('Trending wildcard (exploration)');

    scored.push({
      ...item,
      for_you_score: total,
      interest_score: Number(interestScore.toFixed(2)),
      match_reasons: reasons,
    });
  }

  scored.sort((a, b) => b.for_you_score - a.for_you_score);

  // Diversity re-ranking + exploration slots (no single source > 45% of top N)
  const maxPerSource = Math.max(2, Math.ceil(limit * 0.45));
  const exploreSlots = Math.max(1, Math.round(limit * explorationRate));
  const exploitLimit = Math.max(1, limit - exploreSlots);

  const selected = [];
  const selectedUrls = new Set();
  const srcCounts = {};

  for (const item of scored) {
    if (selected.length >= exploitLimit) break;
    const src = item.source || 'web';
    if ((srcCounts[src] || 0) >= maxPerSource) continue;
    selected.push(item);
    selectedUrls.add(item.url || item.title);
    srcCounts[src] = (srcCounts[src] || 0) + 1;
  }

  // Inject exploration wildcards: high-heat items with low explicit interest score
  const explorePool = scored
    .filter((i) => !selectedUrls.has(i.url || i.title))
    .sort((a, b) => (b.heat_score || 0) - (a.heat_score || 0));

  for (const item of explorePool) {
    if (selected.length >= limit) break;
    selected.push({
      ...item,
      exploration_pick: true,
    });
    selectedUrls.add(item.url || item.title);
  }

  return {
    items: selected.slice(0, limit).map((item, idx) => ({
      ...item,
      rank: idx + 1,
      next_command: item.next_command || `wind sweep "${String(item.suggested_query || item.title || '').replace(/"/g, '').slice(0, 56)}" --deep --pretty`,
    })),
    resonant_clusters,
  };
}
