/**
 * Wind.ai Insider Level Check (`src/level.mjs`) — powers `wind level "<thing>"` & MCP `wind_level`.
 *
 * The default follow-up question after any "what is this?" is always:
 *   「这玩意到底啥水平？」 / "Is this actually any good — what do insiders say?"
 *
 * One call fans out and returns an evidence-locked, graded read (`wind.level.v1`):
 *   - Deep federated sweep (HN, GitHub, ArXiv, OpenReview, Reddit, Web, 公众号, optional X/XHS)
 *   - Drills into the actual insider threads: HN comment trees, GitHub issues/PRs, OpenReview forums
 *   - Classifies every voice as support / skeptical / mixed / neutral (valence + mood fallback)
 *   - Blends the insider stance mix with the Public Reputation (风评) score into a 0–100 level score
 *     and a grade: frontier / solid / incremental / questionable / hype / insufficient
 *   - Surfaces the pushback first, with quotes + clickable receipts
 *   - Emits the default follow-up questions ("what would settle it") and drill-down commands
 *
 * The grade is a heuristic read of the public conversation, NOT a factual ruling — caveats say so.
 */

import { clipText } from './utils.mjs';
import { runSweep } from './sweep.mjs';
import { fetchThread } from './thread.mjs';
import { runReputation, classifyValence } from './reputation.mjs';
import { classifyMood } from './sentiment.mjs';

export const LEVEL_GRADES = {
  frontier: { grade: 'frontier', min: 80, zh: '第一梯队 · 前沿水平', en: 'Frontier / top of the field' },
  solid: { grade: 'solid', min: 65, zh: '扎实 · 一线水平', en: 'Solid / strong practitioner' },
  incremental: { grade: 'incremental', min: 50, zh: '中规中矩 · 增量水平', en: 'Incremental / competent but not new' },
  questionable: { grade: 'questionable', min: 35, zh: '存疑 · 证据不足', en: 'Questionable / needs more evidence' },
  hype: { grade: 'hype', min: 0, zh: '炒作 · 名不副实', en: 'Hype / overblown' },
  insufficient: { grade: 'insufficient', min: null, zh: '样本不足 · 无法定级', en: 'Not enough signal to grade' },
};

const GRADE_ORDER = [
  LEVEL_GRADES.frontier,
  LEVEL_GRADES.solid,
  LEVEL_GRADES.incremental,
  LEVEL_GRADES.questionable,
  LEVEL_GRADES.hype,
];

export function gradeForScore(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return LEVEL_GRADES.insufficient;
  const s = Math.max(0, Math.min(100, Number(score)));
  for (const g of GRADE_ORDER) {
    if (s >= g.min) return g;
  }
  return LEVEL_GRADES.hype;
}

/** Stable identity for a thread URL, or null when the URL is not an insider-thread target. */
export function threadKey(url) {
  const s = String(url || '');
  let m = s.match(/news\.ycombinator\.com\/item\?id=(\d+)/i) || s.match(/^hn:(\d+)$/i);
  if (m) return `hn:${m[1]}`;
  m = s.match(/github\.com\/([^/]+)\/([^/]+)\/(?:issues|pull)\/(\d+)/i);
  if (m) return `gh:${m[1].toLowerCase()}/${m[2].toLowerCase()}#${m[3]}`;
  m = s.match(/openreview\.net\/forum\?id=([A-Za-z0-9_-]+)/i);
  if (m) return `or:${m[1]}`;
  return null;
}

/**
 * Pick the insider threads worth drilling into: HN items, GitHub issues/PRs, OpenReview forums.
 * Deduped, capped at `max`. `deepThreads` (already fetched by a deep sweep) can seed targets too.
 */
export function pickThreadTargets(items = [], deepThreads = [], max = 6) {
  const out = [];
  const seen = new Set();
  const consider = (url) => {
    if (!url || out.length >= max) return;
    const key = threadKey(url);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(url);
  };
  for (const it of Array.isArray(items) ? items : []) consider(it?.url);
  for (const t of Array.isArray(deepThreads) ? deepThreads : []) consider(t?.url);
  return out;
}

/**
 * Stance of a single insider voice toward the thing being graded.
 * Valence first (explicit praise/criticism words), mood as a fallback for obvious cases.
 */
export function classifyStance(text) {
  const { pos, neg } = classifyValence(text);
  if (pos > neg) return 'support';
  if (neg > pos) return 'skeptical';
  if (pos > 0 && neg > 0) return 'mixed';
  const mood = classifyMood(text)?.mood;
  if (mood === 'excitement_support') return 'support';
  if (mood === 'skepticism_critique' || mood === 'mockery_meme' || mood === 'anger_backlash') return 'skeptical';
  return 'neutral';
}

const STANCE_ORDER = { skeptical: 0, mixed: 1, neutral: 2, support: 3 };

function compactSignal(i) {
  return {
    source: i.source,
    kind: i.kind,
    title: i.title,
    url: i.url,
    published_at: i.published_at || null,
    score: typeof i.score === 'number' ? Math.round(i.score * 100) / 100 : null,
    signal_role: i.signal_role || null,
  };
}

function consensusLine(counts) {
  const { support, skeptical, mixed, neutral } = counts;
  const decisive = support + skeptical + mixed;
  if (decisive === 0) {
    return {
      zh: neutral > 0 ? `抓到 ${neutral} 条讨论，但没有明显的看好/质疑倾向` : '没有抓到圈内讨论',
      en: neutral > 0 ? `${neutral} comment(s) captured, with no clear positive or skeptical lean` : 'No insider discussion captured',
    };
  }
  const partsZh = `${support} 看好 / ${skeptical} 质疑${mixed ? ` / ${mixed} 褒贬不一` : ''}`;
  const partsEn = `${support} positive / ${skeptical} skeptical${mixed ? ` / ${mixed} mixed` : ''}`;
  let leanZh;
  let leanEn;
  if (support > skeptical) {
    leanZh = '圈内声音偏正面';
    leanEn = 'Insiders lean positive';
  } else if (skeptical > support) {
    leanZh = '圈内声音偏质疑';
    leanEn = 'Insiders lean skeptical';
  } else {
    leanZh = '圈内声音两极分化';
    leanEn = 'Insiders are split';
  }
  return { zh: `${leanZh}：${partsZh}`, en: `${leanEn}: ${partsEn}` };
}

const SETTLE_QUESTIONS = [
  {
    zh: '要一个可复现的证据：代码 / 权重 / 评测脚本，或者第三方在同样输入下跑出来的同样结果',
    en: 'A reproducible artifact — code, weights or an eval script — or an independent run that gets the same result on the same inputs.',
  },
  {
    zh: '等独立第三方复现或 OpenReview 评审意见，而不是发布当天的热度',
    en: 'An independent replication or OpenReview reviews — not launch-day heat.',
  },
  {
    zh: '和同赛道最强现有方案做一次量化对比，差距写在数字里',
    en: 'A quantified head-to-head against the strongest existing option in the same lane.',
  },
  {
    zh: '看 7 天 / 30 天后的留存与使用数据：热度退去后还有没有人用',
    en: 'Retention and usage 7–30 days out: is anyone still using it after the hype fades?',
  },
];

/**
 * One-shot insider level check ("这玩意到底啥水平 / 圈内人怎么评价").
 * opts: { limit, threads (max threads to drill, default 6; 0 disables), threadLimit, since, sources, deep, reputation, impl }
 * impl: { sweep, thread, rep } — injectable for tests.
 */
export async function runLevel(query, opts = {}) {
  const startedAt = Date.now();
  const q = String(query || '').trim();
  if (!q) throw new Error('runLevel requires a non-empty query');

  const limit = Math.min(Number(opts.limit) || 8, 20);
  const maxThreads = Math.min(Math.max(Number(opts.threads ?? 6) || 0, 0), 10);
  const threadLimit = Math.min(Number(opts.threadLimit) || 20, 40);
  const impl = opts.impl || { sweep: runSweep, thread: fetchThread, rep: runReputation };
  const includeRep = opts.reputation !== false && opts.rep !== false && typeof impl.rep === 'function';
  const threadImpl = typeof impl.thread === 'function' ? impl.thread : null;

  const [sweepRes, repRes] = await Promise.allSettled([
    impl.sweep(q, { deep: opts.deep !== false, since: opts.since, sources: opts.sources, limit }),
    includeRep ? impl.rep(q, { limit }) : Promise.resolve(null),
  ]);
  const sweep = sweepRes.status === 'fulfilled' ? sweepRes.value : null;
  const reputation = repRes.status === 'fulfilled' ? repRes.value : null;

  const allItems = Array.isArray(sweep?.items) ? sweep.items : [];
  const deepThreads = Array.isArray(sweep?.deep_threads) ? sweep.deep_threads : [];
  const targets = maxThreads > 0 && threadImpl ? pickThreadTargets(allItems, deepThreads, maxThreads) : [];

  const threadResults = targets.length
    ? await Promise.allSettled(targets.map((u) => threadImpl(u, { limit: threadLimit })))
    : [];

  const errors = [];
  if (sweepRes.status === 'rejected') errors.push(`sweep: ${sweepRes.reason?.message || sweepRes.reason}`);
  if (repRes.status === 'rejected') errors.push(`reputation: ${repRes.reason?.message || repRes.reason}`);

  // Index any threads the sweep already fetched so a failed drill-down can fall back to them.
  const deepByKey = new Map();
  for (const t of deepThreads) {
    const k = threadKey(t?.url);
    if (k && !deepByKey.has(k)) deepByKey.set(k, t);
  }

  const threads = [];
  threadResults.forEach((r, idx) => {
    const url = targets[idx];
    if (r.status === 'fulfilled' && r.value) {
      threads.push(r.value);
      return;
    }
    if (r.status === 'rejected') {
      const fallback = deepByKey.get(threadKey(url));
      if (fallback && Array.isArray(fallback.top_comments) && fallback.top_comments.length) {
        threads.push({ source: fallback.source, title: fallback.title, url: fallback.url || url, comments: fallback.top_comments });
        return;
      }
      errors.push(`thread ${url}: ${r.reason?.message || r.reason}`);
    }
  });

  const voices = [];
  for (const t of threads) {
    for (const c of Array.isArray(t.comments) ? t.comments : []) {
      if (!c || c.kind === 'issue_body') continue;
      const text = String(c.snippet || c.text || '').trim();
      if (!text || text === '[dead]' || text === '[flagged]') continue;
      voices.push({
        author: c.author || 'anon',
        source: c.source || t.source || 'web',
        stance: classifyStance(text),
        quote: clipText(text, 280),
        url: c.url || t.url || null,
        thread_title: t.title || null,
        thread_url: t.url || null,
      });
    }
  }

  const stance_counts = { support: 0, skeptical: 0, mixed: 0, neutral: 0 };
  for (const v of voices) stance_counts[v.stance] += 1;
  // Pushback first — a level check that buries the skepticism is useless.
  const insider_voices = voices.slice().sort((a, b) => STANCE_ORDER[a.stance] - STANCE_ORDER[b.stance]);

  const receipts = [];
  const seenReceipts = new Set();
  for (const v of insider_voices) {
    if (v.url && !seenReceipts.has(v.url)) {
      seenReceipts.add(v.url);
      receipts.push(v.url);
    }
  }

  const pulse = sweep?.sentiment_pulse || null;
  const decisive = stance_counts.support + stance_counts.skeptical + stance_counts.mixed;
  const insiderScore = decisive > 0 ? 50 + (40 * (stance_counts.support - stance_counts.skeptical)) / decisive : null;
  const repScore = typeof reputation?.reputation_score === 'number' ? reputation.reputation_score : null;
  // A low-evidence / "insufficient" 风评 score is not a verdict on quality — never let it grade something alone.
  const repUsable = repScore !== null && reputation?.verdict !== 'insufficient' && reputation?.evidence_strength !== 'low';

  let score = null;
  if (insiderScore !== null && repUsable) score = Math.round(0.65 * insiderScore + 0.35 * repScore);
  else if (insiderScore !== null) score = Math.round(insiderScore);
  else if (repUsable) score = Math.round(repScore);
  if (score !== null) score = Math.max(0, Math.min(100, score));

  const grade = gradeForScore(score);
  let confidence = 'low';
  if (voices.length >= 12 && threads.length >= 2) confidence = 'high';
  else if (voices.length >= 4 || (reputation?.evidence_strength === 'high' && voices.length >= 2)) confidence = 'medium';

  const consensus = consensusLine(stance_counts);
  const ratioZh = `${stance_counts.support} 看好 / ${stance_counts.skeptical} 质疑 / ${stance_counts.mixed} 褒贬不一`;
  const ratioEn = `${stance_counts.support} positive / ${stance_counts.skeptical} skeptical / ${stance_counts.mixed} mixed`;
  const one_liner_zh =
    score === null
      ? `圈内人怎么看「${q}」：公开讨论样本不足 → ${grade.zh}`
      : `圈内人怎么看「${q}」：${ratioZh} → ${grade.zh}（${score}/100 · 置信度 ${confidence}）`;
  const one_liner_en =
    score === null
      ? `Insider read on "${q}": not enough public discussion to grade → ${grade.en}`
      : `Insider read on "${q}": ${ratioEn} → ${grade.en} (${score}/100, confidence ${confidence})`;

  const rationale = [];
  rationale.push(
    `圈内声音：${voices.length} 条评论（来自 ${threads.length} 个讨论串）中 ${ratioZh}`
  );
  if (reputation) {
    rationale.push(`风评：${reputation.reputation_score}/100 · ${reputation.verdict_badge}（证据强度 ${reputation.evidence_strength} · ${reputation.total_signals} 条信号）${repScore !== null && !repUsable ? ' — 证据强度不足，不计入定级' : ''}`);
  } else {
    rationale.push('风评：未获取（rep 未运行或失败）');
  }
  if (pulse) {
    rationale.push(`舆论情绪：${pulse.dominant_label_zh || pulse.dominant_mood || '—'}（争议指数 ${pulse.controversy_index ?? 0}/100）`);
  }
  rationale.push(
    score === null
      ? `综合定级：${grade.zh}（没有足够的圈内声音或高证据强度的风评信号）`
      : `综合定级：${grade.zh}（${score}/100 · 置信度 ${confidence} · 圈内声音权重 65%${repUsable ? ' + 风评权重 35%' : ''}）`
  );

  const what_would_settle_it = SETTLE_QUESTIONS.map((x) => ({ ...x }));
  if (threads.length === 0) {
    what_would_settle_it.push({
      zh: '还没抓到评论区——把 HN / GitHub Issue / OpenReview 的链接直接喂给 wind thread <url>',
      en: 'No insider threads captured yet — feed a HN / GitHub Issue / OpenReview URL to wind thread <url>.',
    });
  }
  if (!reputation) {
    what_would_settle_it.push({
      zh: `补一份风评：wind rep "${q}"`,
      en: `Add the public reputation read: wind rep "${q}"`,
    });
  }

  const follow_ups = [];
  for (const u of targets.slice(0, 3)) follow_ups.push(`wind thread ${u} --pretty`);
  if (includeRep) follow_ups.push(`wind rep "${q}" --pretty`);
  follow_ups.push(`wind timeline "${q}" --since 30d --pretty`);
  follow_ups.push(`wind sweep "${q}" --deep --pretty`);

  const unconfigured = new Set();
  for (const s of reputation?.sources_unconfigured || []) unconfigured.add(s);
  for (const [name, st] of Object.entries(sweep?.sources || {})) {
    if (st && st.status === 'unconfigured') unconfigured.add(name);
  }

  const next_steps = [];
  if (threads.length === 0) {
    next_steps.push('No insider threads were found — pass a HN / GitHub Issue / OpenReview URL directly: wind thread <url> --pretty');
  } else {
    next_steps.push('Drill into the pushback before repeating the grade: wind thread <thread-url> --pretty');
  }
  next_steps.push(`Deepen the read: wind rep "${q}" --pretty · wind timeline "${q}" --since 30d --pretty`);
  if (unconfigured.has('x') || unconfigured.has('xhs')) {
    next_steps.push('Unlock X / 小红书 / 微博 coverage: wind config set twitterApiIoKey <key> · wind config set tikhubApiKey <key>');
  }
  next_steps.push('To publish a shareable teardown: wind compile <dossier.json> --strict');

  return {
    schema: 'wind.level.v1',
    query: q,
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    verdict: {
      grade: grade.grade,
      label_zh: grade.zh,
      label_en: grade.en,
      score,
      confidence,
      one_liner_zh,
      one_liner_en,
      rationale,
    },
    insider_take: {
      threads_scanned: threads.length,
      voices_total: voices.length,
      stance_counts,
      support_ratio: voices.length ? Math.round((stance_counts.support / voices.length) * 100) / 100 : 0,
      consensus_zh: consensus.zh,
      consensus_en: consensus.en,
      room_mood: pulse?.dominant_mood || null,
      room_mood_label_zh: pulse?.dominant_label_zh || null,
      controversy_index: pulse?.controversy_index ?? null,
    },
    insider_voices,
    receipts,
    evidence: {
      total_signals: sweep?.total_items ?? allItems.length,
      signal_breakdown: sweep?.signal_breakdown || null,
      top_signals: allItems.slice(0, 15).map(compactSignal),
    },
    reputation: reputation || null,
    what_would_settle_it,
    follow_ups,
    caveats: [
      '风评 = 公开舆论情绪分布，不等于事实定性 — reputation is public sentiment, not a factual ruling.',
      'Level check is a heuristic read of public insider voices (HN / GitHub / OpenReview) + 风评; it grades the conversation, not the truth. Read the quotes before repeating the grade.',
      'Small samples skew: with fewer than 4 voices, treat the grade as a hint, not a verdict.',
    ],
    sources_unconfigured: [...unconfigured],
    errors,
    next_steps,
  };
}
