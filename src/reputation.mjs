/**
 * Public Reputation / 风评 Engine (`src/reputation.mjs`)
 *
 * Answers "这个人/项目在公开舆论里风评如何？" during research, with receipts:
 *   - Hacker News (stories + pushback comments)
 *   - Web search (Bing/Baidu, CN + EN queries)
 *   - WeChat Official Accounts (公众号, zero-key)
 *   - Reddit (when reachable)
 *   - X / Twitter, Xiaohongshu / Weibo (when keys are configured)
 *
 * Two layers of reading:
 *   1. Sentiment Pulse moods (fear/despair, skepticism, anger, mockery, excitement) for drama reading
 *   2. General valence lexicon (praise vs criticism) so ordinary reviews like "great talk" or
 *      "overrated" register even when no dramatic mood keyword is present
 *
 * Every conclusion is derived from public signals and always ships with clickable receipts +
 * explicit caveats (风评 ≠ 事实定性).
 */

import * as hn from './providers/hn.mjs';
import * as web from './providers/web.mjs';
import * as wechat from './providers/wechat-mp.mjs';
import * as x from './providers/x.mjs';
import * as xhs from './providers/xhs.mjs';
import * as reddit from './providers/reddit.mjs';
import {
  analyzeSentimentPulse,
  classifyMood,
  isNegativeMood,
  moodLabelZh,
  moodLabelEn,
} from './sentiment.mjs';
import { clipText } from './utils.mjs';

export const SOURCE_LABELS = {
  hn: 'Hacker News',
  web: 'Web / Bing / Baidu',
  wechat: '微信公众号',
  wechat_mp: '微信公众号',
  reddit: 'Reddit',
  x: 'X / Twitter',
  xhs: '小红书 / 微博',
  weibo: '微博',
  github: 'GitHub',
};

export const VERDICTS = {
  positive: { badge: '口碑良好', badge_en: 'Well Regarded', emoji: '🟢' },
  mixed: { badge: '褒贬不一', badge_en: 'Mixed Reception', emoji: '🟡' },
  polarized: { badge: '争议巨大 · 两极分化', badge_en: 'Sharply Polarized', emoji: '🟠' },
  negative: { badge: '风评受损', badge_en: 'Negative Reception', emoji: '🔴' },
  neutral: { badge: '中性信息为主 · 暂无强烈风评', badge_en: 'Neutral / Factual', emoji: '🔵' },
  insufficient: { badge: '样本不足 · 暂不下结论', badge_en: 'Insufficient Evidence', emoji: '⚪' },
};

/**
 * General praise / criticism lexicons for ordinary reputation reading.
 * Kept separate from the Sentiment Pulse mood rules so news-drama reading is not diluted.
 */
const POSITIVE_VALENCE = [
  /\b(great|excellent|awesome|amazing|fantastic|brilliant|talented|genius|legend(ary)?|best|good|solid|helpful|insightful|valuable|honest|humble|respect(ed)?|recommend(ed)?|love[sd]?|impressive|incredible|outstanding|superb|stellar|top[- ]tier|goat|sharp|thoughtful|generous|prolific|beloved|admire[sd]?|favorite|favourite|interesting|fascinating|promising|exciting|excited|cool|wonderful|enjoyable|neat)\b/gi,
  /牛逼|厉害|优秀|干货|好评|推荐|值得|良心|靠谱|太强|很强|真强|大佬|顶尖|出色|喜欢|支持|感谢|有用|宝藏|神仙|膜拜|认可|尊敬|佩服|传奇|天才|大神|高质量|真诚|谦逊|高产|点赞|好感|有趣|有意思|看好|期待|精彩|很棒|不错|惊艳/,
];
const NEGATIVE_VALENCE = [
  /\b(terrible|awful|worst|bad|boring|disappoint(ing|ed)?|overrated|fraud|grift(er)?|controversial|toxic|dishonest|arrogant|cringe|sellout|hypocrit(e|ical)|narcissis(t|tic)|self[- ]promot(ing|er)|racist|sexist|scam(mer)?|liar|shill|mediocre|underwhelming|lazy|wrong|misleading|hype[d]?|pump(ing)?|backlash|banned|jail|convicted|lawsuit|sued|steal(s|ing)?|plagiar\w*|fake|hoax|dumb|stupid|idiot|grifter)\b/gi,
  /割韭菜|骗子|翻车|塌房|黑料|劣迹|争议|讨厌|反感|恶心|失望|不行|差评|不靠谱|恰烂钱|洗稿|抄袭|造假|造谣|智商税|水货|名不副实|盛名之下|人设崩塌|下头|拉胯|嘴硬|双标|傲慢|虚伪|圈钱|膨胀|飘了|烂钱|骗|烂|菜|喷|骂/,
];

export function classifyValence(text) {
  const s = String(text || '');
  let pos = 0;
  let neg = 0;
  for (const re of POSITIVE_VALENCE) pos += (s.match(re) || []).length;
  for (const re of NEGATIVE_VALENCE) neg += (s.match(re) || []).length;
  return { pos, neg, net: pos - neg };
}

const MAX_TOTAL_ITEMS = 80;

function defaultAdapters() {
  return {
    hn: (name, limit) => hn.search(name, { limit: Math.min(limit + 4, 20) }),
    web_zh: (name, limit) => web.search(`${name} 评价 口碑 怎么样`, { limit: Math.min(limit, 8) }),
    web_en: (name, limit) => web.search(`${name} review`, { limit: Math.min(limit, 8) }),
    wechat: (name, limit) => wechat.searchWechatMp(name, { limit: Math.min(limit, 6) }),
    reddit: (name, limit) => reddit.search(name, { limit: Math.min(limit, 6) }),
    x: (name, limit) => (x.isConfigured() ? x.search(`"${name}"`, { limit: Math.min(limit, 10), mode: 'top' }) : []),
    xhs: (name, limit) => (xhs.isConfigured() ? xhs.search(name, { limit: Math.min(limit, 6), withComments: true }) : []),
  };
}

function itemText(it) {
  return `${it?.title || ''} ${it?.snippet || it?.text || ''}`.trim();
}

function isCommentLike(it) {
  return (
    it.kind === 'comment' ||
    it.kind === 'quote_tweet' ||
    it.kind === 'review' ||
    it.signal_role === 'comment_pushback'
  );
}

/**
 * Read one signal: mood (drama pulse) + valence (praise/criticism) → weighted stance.
 */
function readSignal(it) {
  const text = itemText(it);
  const moodRes = classifyMood(text);
  const valence = classifyValence(text);
  let stance = 'neutral';
  if (moodRes.mood === 'excitement_support') stance = 'positive';
  else if (isNegativeMood(moodRes.mood)) stance = 'negative';
  else if (valence.pos > valence.neg) stance = 'positive';
  else if (valence.neg > valence.pos) stance = 'negative';

  const commentMultiplier = isCommentLike(it) ? 1.5 : 1;
  // Articles/headlines often contain a single charged word (e.g. "回应争议"); require a
  // stronger valence signal (or an explicit mood) before counting them as praise/criticism.
  if (!isCommentLike(it) && moodRes.hits === 0 && Math.abs(valence.net) < 2) {
    stance = 'neutral';
  }
  const evidenceHits = Math.max(1, moodRes.hits + Math.abs(valence.net));
  return {
    mood: moodRes.mood,
    moodHits: moodRes.hits,
    valence,
    stance,
    weight: commentMultiplier,
    strength: evidenceHits * commentMultiplier,
  };
}

function stanceLabelZh(read) {
  if (read.stance === 'positive') {
    return read.mood === 'excitement_support' ? moodLabelZh(read.mood) : '正面评价';
  }
  if (read.stance === 'negative') {
    return read.mood !== 'neutral_factual' ? moodLabelZh(read.mood) : '负面评价';
  }
  return '中性信息';
}

/**
 * Pure aggregator: turn raw public signals into an evidence-locked reputation report.
 */
export function summarizeReputation(items = [], meta = {}) {
  const target = meta.target || '';
  const sources_failed = Array.isArray(meta.sources_failed) ? meta.sources_failed : [];
  const sources_unconfigured = Array.isArray(meta.sources_unconfigured) ? meta.sources_unconfigured : [];

  // Dedupe by URL and drop textless noise
  const seen = new Set();
  const usable = [];
  for (const it of items) {
    if (!it) continue;
    const text = itemText(it);
    if (!text) continue;
    const key = (it.url || `${it.source || 'web'}:${it.title || ''}`).toLowerCase().replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    usable.push(it);
    if (usable.length >= MAX_TOTAL_ITEMS) break;
  }

  const pulse = analyzeSentimentPulse(usable);
  const reads = usable.map((it) => ({ it, read: readSignal(it) }));

  let posWeight = 0;
  let negWeight = 0;
  let neutralWeight = 0;
  for (const { read } of reads) {
    if (read.stance === 'positive') posWeight += read.weight;
    else if (read.stance === 'negative') negWeight += read.weight;
    else neutralWeight += read.weight;
  }
  const totalWeight = posWeight + negWeight + neutralWeight || 1;

  // 0..100: 50 = neutral, 100 = unanimous praise, 0 = unanimous backlash
  const rawScore = 50 + ((posWeight - negWeight) / totalWeight) * 50;
  const reputation_score = Math.max(0, Math.min(100, Math.round(rawScore)));

  const positive_pct = Math.round((posWeight / totalWeight) * 100);
  const negative_pct = Math.round((negWeight / totalWeight) * 100);
  const neutral_pct = Math.max(0, 100 - positive_pct - negative_pct);

  // Stance polarization: 1 when praise and criticism are evenly split
  const emotionalWeight = posWeight + negWeight;
  const stance_polarization = emotionalWeight > 0
    ? Number((1 - Math.abs(posWeight - negWeight) / emotionalWeight).toFixed(2))
    : 0;
  const isPolarized = stance_polarization >= 0.65 && posWeight >= 3 && negWeight >= 3 && usable.length >= 4;

  // Verdict
  let verdict = 'insufficient';
  if (usable.length >= 3) {
    if (isPolarized || (pulse.dominant_mood === 'polarized' && posWeight >= 2 && negWeight >= 2)) verdict = 'polarized';
    else if (posWeight < 2 && negWeight < 2) verdict = 'neutral'; // too little emotional evidence to call it
    else if (reputation_score >= 60 && posWeight >= 2 && posWeight > negWeight) verdict = 'positive';
    else if (negWeight === 0 && posWeight >= 2) verdict = positive_pct >= 30 ? 'positive' : 'neutral';
    else if ((negWeight >= 2 && negWeight >= posWeight * 2 && reputation_score < 50) || reputation_score < 35) verdict = 'negative';
    else verdict = 'mixed';
  }
  const v = VERDICTS[verdict];

  // Dominant reading: drama mood first, fall back to valence direction
  let dominant_mood = pulse.dominant_mood;
  let dominant_label_zh = pulse.dominant_label_zh;
  let dominant_label_en = pulse.dominant_label_en;
  if (isPolarized) {
    dominant_mood = 'polarized';
    dominant_label_zh = moodLabelZh('polarized');
    dominant_label_en = moodLabelEn('polarized');
  } else if (dominant_mood === 'neutral_factual' && verdict !== 'neutral' && verdict !== 'insufficient') {
    if (posWeight > negWeight && posWeight > 0) {
      dominant_mood = 'positive_valence';
      dominant_label_zh = '整体正面评价为主';
      dominant_label_en = 'Mostly Positive Reception';
    } else if (negWeight > posWeight && negWeight > 0) {
      dominant_mood = 'negative_valence';
      dominant_label_zh = '整体负面评价为主';
      dominant_label_en = 'Mostly Negative Reception';
    }
  }

  // Controversy index 0..100
  const quotePool = reads.filter(({ read }) => read.stance !== 'neutral');
  const controversy_index = Math.min(
    100,
    Math.round((negWeight / totalWeight) * 70 + stance_polarization * 30 + Math.min(quotePool.length * 2, 20))
  );

  // Per-platform breakdown (stance-based)
  const bySource = new Map();
  for (const entry of reads) {
    const src = entry.it.source || 'web';
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src).push(entry);
  }
  const platform_breakdown = [...bySource.entries()]
    .map(([source, arr]) => {
      const buckets = { positive: 0, negative: 0, neutral: 0 };
      const moodCounts = {};
      for (const { read } of arr) {
        buckets[read.stance] += 1;
        moodCounts[read.mood] = (moodCounts[read.mood] || 0) + 1;
      }
      const topMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral_factual';
      let dominant = topMood;
      let dominant_label_zh = moodLabelZh(topMood);
      if (topMood === 'neutral_factual') {
        if (buckets.positive > buckets.negative) { dominant = 'positive_valence'; dominant_label_zh = '正面评价为主'; }
        else if (buckets.negative > buckets.positive) { dominant = 'negative_valence'; dominant_label_zh = '负面评价为主'; }
      }
      return {
        source,
        label: SOURCE_LABELS[source] || source,
        count: arr.length,
        dominant_mood: dominant,
        dominant_label_zh,
        sentiment: buckets,
      };
    })
    .sort((a, b) => b.count - a.count);

  // Representative quotes: strongest criticism + strongest praise
  const toQuote = ({ it, read }) => ({
    stance: read.stance,
    mood: read.mood,
    mood_label_zh: stanceLabelZh(read),
    source: it.source || 'web',
    author: it.author || 'unknown',
    quote: clipText(it.snippet || it.text || it.title || '', 220),
    url: it.url || '',
    published_at: it.published_at || null,
    strength: Number(read.strength.toFixed(2)),
  });
  const negativeQuotes = reads
    .filter(({ read }) => read.stance === 'negative')
    .sort((a, b) => b.read.strength - a.read.strength)
    .slice(0, 4)
    .map(toQuote);
  const positiveQuotes = reads
    .filter(({ read }) => read.stance === 'positive')
    .sort((a, b) => b.read.strength - a.read.strength)
    .slice(0, 3)
    .map(toQuote);
  const representative_quotes = [...negativeQuotes, ...positiveQuotes]
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 6)
    .map(({ strength, ...q }) => q);

  // Receipts: every claim must be clickable
  const receipts = usable
    .filter((it) => it.url)
    .slice(0, 12)
    .map((it) => ({
      source: it.source || 'web',
      title: clipText(it.title || it.url, 140),
      url: it.url,
      published_at: it.published_at || null,
    }));

  const evidence_strength =
    usable.length >= 15 && platform_breakdown.length >= 3
      ? 'high'
      : usable.length >= 6
        ? 'medium'
        : 'low';

  const srcSummary = platform_breakdown.map((p) => `${p.label} ${p.count}`).join(' · ');
  const summary_zh =
    usable.length === 0
      ? `关于「${target}」的公开风评：本次未采集到足够的公开信号，暂不下结论。可尝试更具体的名字/账号，或配置 X / 小红书来源后重试。`
      : `关于「${target}」的公开风评：共 ${usable.length} 条公开信号（${srcSummary}），口碑分 ${reputation_score}/100，判定「${v.badge}」。主导风向：${dominant_label_zh}（争议指数 ${controversy_index}/100）。负面 ${negative_pct}% · 正面 ${positive_pct}% · 中性 ${neutral_pct}%。风评为公开舆论情绪分布，非事实定性，请点开回执链接核验原文。`;
  const summary_en =
    usable.length === 0
      ? `Public reputation for "${target}": no sufficient public signals collected — no verdict yet. Try a more specific name/handle or configure X / Xiaohongshu sources.`
      : `Public reputation for "${target}": ${usable.length} public signals analyzed (${srcSummary}); reputation score ${reputation_score}/100, verdict "${v.badge_en}". Dominant reading: ${dominant_label_en} (controversy ${controversy_index}/100). Negative ${negative_pct}% · Positive ${positive_pct}% · Neutral ${neutral_pct}%. Reputation reflects public sentiment, not a factual ruling — open the receipt links to verify.`;

  const caveats = [
    '风评 = 公开信号的舆论情绪分布，不等于事实定性；每条结论都附可点击回执（url），请核验原文。',
  ];
  if (evidence_strength === 'low') {
    caveats.push(`当前样本量 ${usable.length} 条，证据强度 low，结论仅供参考，不宜单独作为尽调依据。`);
  }
  if (sources_failed.length > 0) {
    caveats.push(`以下来源本次未返回（网络/限流）：${sources_failed.map((f) => f.source).join(', ')}。`);
  }
  if (sources_unconfigured.includes('x') || sources_unconfigured.includes('xhs')) {
    caveats.push(
      '未配置 X / 小红书 / 微博 key（wind config set twitterApiIoKey / tikhubApiKey），社交平台样本可能缺失。'
    );
  }

  return {
    reputation_score,
    verdict,
    verdict_badge: v.badge,
    verdict_badge_en: v.badge_en,
    verdict_emoji: v.emoji,
    dominant_mood,
    dominant_label_zh,
    dominant_label_en,
    controversy_index,
    polarization: stance_polarization,
    stance_polarization,
    sentiment_ratio: {
      positive_pct,
      negative_pct,
      neutral_pct,
    },
    stance_distribution: {
      positive: posWeight,
      negative: negWeight,
      neutral: neutralWeight,
    },
    mood_percentages: pulse.percentages,
    mood_distribution: pulse.distribution,
    evidence_strength,
    total_signals: usable.length,
    platform_breakdown,
    representative_quotes,
    receipts,
    sources_failed,
    sources_unconfigured,
    caveats,
    summary_zh,
    summary_en,
  };
}

/**
 * Live reputation probe: concurrently gathers public reception across sources and summarizes it.
 * Pass `opts.adapters` to inject deterministic sources (tests / custom pipelines).
 */
export async function runReputation(target, opts = {}) {
  const startedAt = Date.now();
  const cleaned = String(target || '').trim().replace(/^@/, '');
  if (!cleaned) throw new Error('runReputation requires a non-empty target');

  const limit = Math.min(Number(opts.limit) || 8, 20);
  const customAdapters = opts.adapters || null;
  const adapters = customAdapters || defaultAdapters();

  const plan = [
    { key: 'hn', fn: adapters.hn },
    { key: 'web', fn: adapters.web_zh },
    { key: 'web', fn: adapters.web_en },
    { key: 'wechat', fn: adapters.wechat },
    { key: 'reddit', fn: adapters.reddit },
    { key: 'x', fn: adapters.x },
    { key: 'xhs', fn: adapters.xhs },
  ].filter((p) => typeof p.fn === 'function');

  const settled = await Promise.allSettled(plan.map((p) => p.fn(cleaned, limit)));

  const items = [];
  const sources_failed = [];
  settled.forEach((res, i) => {
    const key = plan[i].key;
    if (res.status === 'fulfilled') {
      if (Array.isArray(res.value)) items.push(...res.value);
    } else {
      sources_failed.push({ source: key, error: res.reason?.message || String(res.reason) });
    }
  });

  const sources_unconfigured = [];
  if (!customAdapters) {
    if (!x.isConfigured()) sources_unconfigured.push('x');
    if (!xhs.isConfigured()) sources_unconfigured.push('xhs');
  }

  const summary = summarizeReputation(items, {
    target: cleaned,
    sources_failed,
    sources_unconfigured,
  });

  return {
    schema: 'wind.reputation.v1',
    target: cleaned,
    probed_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    ...summary,
  };
}
