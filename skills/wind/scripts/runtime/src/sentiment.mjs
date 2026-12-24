/**
 * Bilingual Tension & Sentiment Pulse Engine (`src/sentiment.mjs`)
 *
 * Proactively reads the room across English + Chinese signals & comment threads
 * so Wind automatically surfaces fear/despair, skepticism, anger, mockery, or polarization
 * WITHOUT waiting for the user to hint at the public's emotional reaction.
 */

import { clipText } from './utils.mjs';

const MOOD_RULES = {
  fear_despair: {
    label_zh: '恐惧与绝望主导',
    label_en: 'Fear & Despair Dominant',
    patterns: [
      /\bdepressing\b/i, /\bgrim\b/i, /\bdoomed\b/i, /\btwo-tier\b/i, /\bplebs?\b/i,
      /\bshook\b/i, /\bmercy of the machine\b/i, /\bterrifying\b/i, /\bscary\b/i,
      /\bexistential\b/i, /\bno hope\b/i, /\bjobless\b/i, /\breplaced\b/i,
      /\bclosed off\b/i, /\bsecret knowledge\b/i, /\bnot for us\b/i, /\bhoarding\b/i,
      /绝望|恐惧|没希望|窒息|恐慌|失业|替代危机|被淘汰|锁进.*VIP|普通人.*用不上|工具平权|阶层固化|细思极恐|毛骨悚然|完了|焦虑/,
    ],
  },
  skepticism_critique: {
    label_zh: '高度质疑与拆台主导',
    label_en: 'Skepticism & Technical Pushback',
    patterns: [
      /\btrust[- ]me[- ]bro\b/i, /\bdoesn't reproduce\b/i, /\bnot reproduce\b/i, /\boverhyped?\b/i,
      /\bpseudo[- ]?science\b/i, /\banti-singularity\b/i, /\bwrapper\b/i, /\bcherry[- ]?picked\b/i,
      /\bmisleading\b/i, /\bdeceptive\b/i, /\bvaporware\b/i, /\bworthless\b/i, /\bno proof\b/i,
      /\bno evidence\b/i, /\bunverified\b/i, /\bmarketing\b/i, /\bhype\b/i, /\bskeptical\b/i,
      /没实锤|无实锤|仅凭猜测|套壳|复现不了|未复现|放卫星|吹牛|质疑|翻车|罗生门|画饼|公关|水分|存疑|打脸|漏洞|不成立/,
    ],
  },
  anger_backlash: {
    label_zh: '愤怒抗议与维权爆发',
    label_en: 'Anger & Backlash',
    patterns: [
      /\bscam\b/i, /\bstolen\b/i, /\bstealing\b/i, /\blicense violation\b/i, /\bunacceptable\b/i,
      /\bboycott\b/i, /\blawsuit\b/i, /\bshameless\b/i, /\boutrage\b/i, /\bfurious\b/i,
      /\banti-consumer\b/i, /\bnerfing\b/i, /\bcontrol you\b/i,
      /立案|侵权|网暴|造谣|恶心|抵制|退群|违约|愤怒|无耻|吃相难看|维权|报警|谴责|拉黑|背刺/,
    ],
  },
  mockery_meme: {
    label_zh: '群嘲玩梗与吃瓜看戏',
    label_en: 'Mockery & Meme Culture',
    patterns: [
      /\blmao\b/i, /\blol\b/i, /\bclown\b/i, /\bhoi polloi\b/i, /\bpriesthood\b/i,
      /\bctrl\+h\b/i, /\bjoke\b/i, /\bcomedy\b/i, /\bipo launch problem\b/i,
      /笑死|嘉豪|抽象|画地为牢|刻舟求剑|下桌|搞笑|乐子|小丑|整活|脱口秀|离谱|绷不住/,
    ],
  },
  excitement_support: {
    label_zh: '积极看好与赞叹突破',
    label_en: 'Excitement & Support',
    patterns: [
      /\bbreakthrough\b/i, /\blegit\b/i, /\bimpressive\b/i, /\bcracked\b/i, /\bamazing\b/i,
      /\blove this\b/i, /\bgame[- ]?changer\b/i, /\btransformative\b/i, /\bincredible\b/i,
      // Ordinary positive reactions (e.g. "Very interesting idea!", "Great idea", "nice work")
      /\binteresting\b/i, /\bfascinating\b/i, /\bexciting\b/i, /\bexcited\b/i,
      /\b(?:great|cool|good|nice|brilliant|awesome|excellent|wonderful|promising|solid)\s+(?:idea|work|project|paper|tool|demo|release|write[- ]?up|post)\b/i,
      /\b(?:very|really|super|genuinely)\s+(?:interesting|impressive|cool|exciting|promising)\b/i,
      /\bcan'?t wait\b/i, /\bwell done\b/i, /\bnice work\b/i, /\bgreat work\b/i,
      /真香|牛逼|实至名归|里程碑|强悍|突破|开源万岁|神作|惊艳|太强了|值得敬佩|有趣|有意思|很棒|不错|期待|精彩|厉害|看好/,
    ],
  },
};

// Praise idioms that contain a "scary" word: "scary good", "terrifyingly impressive",
// "scary how fast this is" — these are hype, not fear/despair. Neutralize them before scoring.
const POSITIVE_FEAR_IDIOM_RE = /\b(?:scary|scarily|terrifying(?:ly)?|insanely|absurdly|ridiculously)\s+(?:good|great|fast|quick(?:ly)?|impressive|well|smart|capable|accurate|cheap|strong|powerful|talented)\b|\bscary\s+how\s+(?:good|fast|well|impressive|smart)\b/gi;

const NEGATIVE_MOODS = new Set(['fear_despair', 'skepticism_critique', 'anger_backlash', 'mockery_meme']);

export function isNegativeMood(mood) {
  return NEGATIVE_MOODS.has(mood);
}

export function moodLabelZh(mood) {
  if (mood === 'polarized') return '舆论剧烈撕裂（支持与反噬两极分化）';
  return MOOD_RULES[mood]?.label_zh || '中性信息流主导';
}

export function moodLabelEn(mood) {
  if (mood === 'polarized') return 'Sharply Polarized (Split Between Hype & Pushback)';
  return MOOD_RULES[mood]?.label_en || 'Neutral / Factual';
}

/**
 * Classify a single text/signal across mood dimensions.
 */
export function classifyMood(text) {
  const s = String(text || '').replace(POSITIVE_FEAR_IDIOM_RE, ' ');
  const scores = {
    fear_despair: 0,
    skepticism_critique: 0,
    anger_backlash: 0,
    mockery_meme: 0,
    excitement_support: 0,
  };

  for (const [mood, cfg] of Object.entries(MOOD_RULES)) {
    for (const pat of cfg.patterns) {
      if (pat.test(s)) scores[mood] += 1;
    }
  }

  let bestMood = 'neutral_factual';
  let bestScore = 0;
  for (const [mood, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestMood = mood;
    }
  }

  return { mood: bestMood, hits: bestScore, scores };
}

/**
 * Aggregate mood, polarization, controversy index, and sharpest quotes across a signal set.
 */
export function analyzeSentimentPulse(items = []) {
  const distribution = {
    fear_despair: 0,
    skepticism_critique: 0,
    anger_backlash: 0,
    mockery_meme: 0,
    excitement_support: 0,
    neutral_factual: 0,
  };

  const quoteCandidates = [];
  let nonNeutral = 0;
  let negCount = 0;
  let posCount = 0;

  for (const item of items) {
    if (!item) continue;
    const text = `${item.title || ''} ${item.snippet || item.text || ''}`;
    const res = classifyMood(text);
    // Weight comments/pushback 1.5x when measuring room emotion
    const isComment = item.kind === 'comment' || item.kind === 'quote_tweet' || item.kind === 'review' || item.signal_role === 'comment_pushback';
    const weight = isComment ? 1.5 : 1;

    distribution[res.mood] = Number((distribution[res.mood] + weight).toFixed(2));
    if (res.mood !== 'neutral_factual') {
      nonNeutral += weight;
      if (NEGATIVE_MOODS.has(res.mood)) negCount += weight;
      if (res.mood === 'excitement_support') posCount += weight;
      quoteCandidates.push({
        source: item.source || 'web',
        author: item.author || 'unknown',
        mood: res.mood,
        url: item.url || '',
        quote: clipText(item.snippet || item.text || item.title || '', 220),
        strength: res.hits * (isComment ? 1.6 : 1),
      });
    }
  }

  const totalWeight = Object.values(distribution).reduce((a, b) => a + b, 0) || 1;
  const percentages = {};
  for (const [k, v] of Object.entries(distribution)) {
    percentages[k] = Math.round((v / totalWeight) * 100);
  }

  // Polarization: 1 when strong positive and strong negative are evenly split
  const emotionalTotal = negCount + posCount;
  const polarization = emotionalTotal > 0
    ? Number((1 - Math.abs(negCount - posCount) / emotionalTotal).toFixed(2))
    : 0;

  // Pick dominant non-neutral mood (or polarized if fiercely split)
  let dominantMood = 'neutral_factual';
  let topNonNeutralVal = 0;
  for (const [k, v] of Object.entries(distribution)) {
    if (k === 'neutral_factual') continue;
    if (v > topNonNeutralVal) {
      topNonNeutralVal = v;
      dominantMood = k;
    }
  }

  const isPolarized = polarization >= 0.65 && negCount >= 2 && posCount >= 2;
  const effectiveDominant = isPolarized ? 'polarized' : dominantMood;

  const dominantLabelZh = effectiveDominant === 'polarized'
    ? '舆论剧烈撕裂（支持与反噬两极分化）'
    : (MOOD_RULES[effectiveDominant]?.label_zh || '中性信息流主导');
  const dominantLabelEn = effectiveDominant === 'polarized'
    ? 'Sharply Polarized (Split Between Hype & Pushback)'
    : (MOOD_RULES[effectiveDominant]?.label_en || 'Neutral / Factual');

  // Controversy index 0..100
  const negShare = nonNeutral > 0 ? negCount / totalWeight : 0;
  const controversyIndex = Math.min(
    100,
    Math.round(negShare * 70 + polarization * 30 + Math.min(quoteCandidates.length * 2, 20))
  );

  quoteCandidates.sort((a, b) => b.strength - a.strength);
  const topQuotes = quoteCandidates.slice(0, 6).map(({ strength, ...q }) => q);

  const summaryZh = items.length === 0
    ? '暂无足够样本分析风向。'
    : `共分析 ${items.length} 条信号，当前主流风向为「${dominantLabelZh}」（争议指数 ${controversyIndex}/100；恐惧绝望 ${percentages.fear_despair}% · 质疑拆台 ${percentages.skepticism_critique}% · 愤怒维权 ${percentages.anger_backlash}% · 群嘲玩梗 ${percentages.mockery_meme}% · 看好赞叹 ${percentages.excitement_support}%）。`;

  const summaryEn = items.length === 0
    ? 'Insufficient signals to estimate sentiment pulse.'
    : `Analyzed ${items.length} signals — dominant room mood: ${dominantLabelEn} (controversy ${controversyIndex}/100; fear/despair ${percentages.fear_despair}%, skepticism ${percentages.skepticism_critique}%, anger ${percentages.anger_backlash}%, mockery ${percentages.mockery_meme}%, excitement ${percentages.excitement_support}%).`;

  return {
    total_analyzed: items.length,
    dominant_mood: effectiveDominant,
    dominant_label_zh: dominantLabelZh,
    dominant_label_en: dominantLabelEn,
    controversy_index: controversyIndex,
    polarization,
    distribution,
    percentages,
    top_pushback_quotes: topQuotes,
    summary_zh: summaryZh,
    summary_en: summaryEn,
  };
}
