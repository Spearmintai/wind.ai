/**
 * Wind.ai One-Shot Research Orchestrator (`src/research.mjs`) — v2.3
 *
 * `wind research "<anything>"` / MCP `wind_research` is the DEFAULT entry point for
 * ANY question that needs live search or investigation ("研究 / 调查 / 吃瓜 / 查一下 /
 * 为什么火了 / 风评 / 值不值得 / how did X go viral").
 *
 * One call fans out concurrently and returns a compact, evidence-locked research pack:
 *   - Deep federated sweep (HN, GitHub, ArXiv, OpenReview, Web/Zhihu/Baidu, 公众号, Reddit, optional X/XHS)
 *   - Sentiment Pulse (the real room mood)
 *   - Public Reputation / 风评 (score, verdict badge, platform breakdown, quotes, receipts)
 *   - Identity probe when the query looks like a handle / owner/repo (GitHub + academic + HN mentions)
 *   - Chronology anchors (earliest → latest dated signal) for "how did it blow up" forensics
 *
 * Also exports `installRoutingRule()` used by `wind init` to make Wind the default research
 * route in CLAUDE.md / AGENTS.md for any coding agent.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSweep } from './sweep.mjs';
import { runReputation } from './reputation.mjs';
import { runWhois } from './whois.mjs';
import { runTimeline, compactTimeline, parseTimelineDays } from './timeline.mjs';

export const RESEARCH_PLAYBOOK = 'playbooks/general-investigation.md';

const ENTITY_RE = /^@?[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)?$/;

/**
 * True when the query reads like a single handle / owner/repo / github URL
 * (i.e. a good candidate for the identity + whois probe).
 */
export function looksLikeEntity(query) {
  const s = String(query || '').trim();
  if (!s) return false;
  if (/github\.com\//i.test(s)) return true;
  if (/\s/.test(s)) return false;
  return ENTITY_RE.test(s);
}

function compactSignal(i) {
  return {
    source: i.source,
    kind: i.kind,
    title: i.title,
    url: i.url,
    published_at: i.published_at || null,
    author: i.author || null,
    score: typeof i.score === 'number' ? Math.round(i.score * 100) / 100 : null,
    signal_role: i.signal_role || null,
    snippet: i.snippet ? String(i.snippet).slice(0, 280) : null,
  };
}

/**
 * One-shot deep research on any query.
 * opts: { since, sources, limit, deep (default true), reputation (default true), whois (default auto), impl (tests) }
 */
export async function runResearch(query, opts = {}) {
  const startedAt = Date.now();
  const q = String(query || '').trim();
  if (!q) throw new Error('runResearch requires a non-empty query');

  const limit = Math.min(Number(opts.limit) || 8, 20);
  const impl = opts.impl || { sweep: runSweep, rep: runReputation, whois: runWhois, timeline: runTimeline };
  const includeRep = opts.reputation !== false && opts.rep !== false;
  const includeWhois = opts.whois === true || (opts.whois !== false && looksLikeEntity(q));
  const includeTimeline = opts.timeline !== false;
  // Injected test impls without a `timeline` hook skip the network-bound native timeline.
  const timelineImpl = impl.timeline || (opts.impl ? null : runTimeline);
  // Native timeline defaults to a 30d time-truncated chronicle; honour a wider --since when given.
  const tlSinceRaw = opts.timelineSince || opts.since || '30d';
  const tlSince = parseTimelineDays(tlSinceRaw) >= 3 ? tlSinceRaw : '30d';

  const [sweepRes, repRes, whoisRes, timelineRes] = await Promise.allSettled([
    impl.sweep(q, { deep: opts.deep !== false, since: opts.since, sources: opts.sources, limit }),
    includeRep ? impl.rep(q, { limit }) : Promise.resolve(null),
    includeWhois ? impl.whois(q, { reputation: false }) : Promise.resolve(null),
    includeTimeline && timelineImpl
      ? timelineImpl(q, { since: tlSince, buckets: opts.buckets, limit, sources: opts.sources, noLedger: opts.noLedger })
      : Promise.resolve(null),
  ]);

  const sweep = sweepRes.status === 'fulfilled' ? sweepRes.value : null;
  const reputation = repRes.status === 'fulfilled' ? repRes.value : null;
  const identity = whoisRes.status === 'fulfilled' ? whoisRes.value : null;
  const timelineFull = timelineRes.status === 'fulfilled' ? timelineRes.value : null;
  const timeline = timelineFull ? compactTimeline(timelineFull) : null;

  const allItems = Array.isArray(sweep?.items) ? sweep.items : [];
  const topSignals = allItems.slice(0, 15).map(compactSignal);

  const source_counts = {};
  for (const it of allItems) {
    const src = it.source || 'web';
    source_counts[src] = (source_counts[src] || 0) + 1;
  }

  // Chronology anchors: earliest dated signal → latest dated signal
  const dated = allItems
    .filter((i) => i.published_at && !Number.isNaN(Date.parse(i.published_at)))
    .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at));
  const earliest = dated[0] || null;
  const latest = dated[dated.length - 1] || null;
  const chronology = {
    dated_signals: dated.length,
    earliest: earliest ? { published_at: earliest.published_at, source: earliest.source, title: earliest.title, url: earliest.url } : null,
    latest: latest ? { published_at: latest.published_at, source: latest.source, title: latest.title, url: latest.url } : null,
    milestones: dated.slice(0, 12).map((i) => ({ published_at: i.published_at, source: i.source, title: i.title, url: i.url })),
  };

  const unconfigured = new Set();
  for (const s of reputation?.sources_unconfigured || []) unconfigured.add(s);
  for (const [name, st] of Object.entries(sweep?.sources || {})) {
    if (st && st.status === 'unconfigured') unconfigured.add(name);
  }

  const pulse = sweep?.sentiment_pulse || null;
  const summary_lines = [];
  if (pulse?.dominant_label_zh) {
    summary_lines.push(`风向 / 媒体向：${pulse.dominant_label_zh}（争议指数 ${pulse.controversy_index ?? 0}/100）`);
  }
  if (reputation?.verdict_badge) {
    summary_lines.push(`风评：${reputation.reputation_score}/100 · ${reputation.verdict_badge}（证据强度 ${reputation.evidence_strength} · ${reputation.total_signals} 条信号）`);
  }
  if (earliest) {
    summary_lines.push(`最早信号：${earliest.published_at} · [${earliest.source}] ${String(earliest.title || '').slice(0, 90)}`);
  }
  if (latest && latest !== earliest) {
    summary_lines.push(`最新信号：${latest.published_at} · [${latest.source}] ${String(latest.title || '').slice(0, 90)}`);
  }
  if (timeline) {
    const peak = timeline.anchors?.peak;
    summary_lines.push(
      `原生时间线：${timeline.days} 天 · ${timeline.window_count} 个时间截断窗口 · 峰值 ${peak?.window || '—'}（${peak?.count ?? 0} 条 · ${peak?.mood_label_zh || '—'}）· 风向转折/突变 ${timeline.inflections?.length || 0} 次`
    );
  }

  const next_steps = [];
  if (unconfigured.has('x') || unconfigured.has('xhs')) {
    next_steps.push('Unlock X / 小红书 / 微博 coverage: wind config set twitterApiIoKey <key> · wind config set tikhubApiKey <key>');
  }
  next_steps.push(`Read ${RESEARCH_PLAYBOOK} for the full workflow (growth forensics, thread drill-down, compile --strict).`);
  next_steps.push('Native timeline: use timeline.windows[] as your Chronicle beats (each window carries the mood, top voices, quotes and receipts of that time slice — never hand-sort dates). Deeper slices: wind timeline <q> --since 90d --buckets 12 --pretty');
  next_steps.push('Drill deeper: wind thread <top-url> · wind read <url> · wind diff <url> · wind palette <A> <B> --deep');
  next_steps.push('Default follow-up — “这玩意到底啥水平 / 圈内人怎么评价”: wind level "<query>" --pretty (insider threads + stance mix + 风评 → graded verdict + what would settle it)');
  next_steps.push('Macro / industry / market-data questions: wind\'s web source is Bing RSS + Baidu (strong on CN sources, weak on English industry news) — pair this pack with your host WebSearch, then wind read <best-url> for clean text + receipts and wind compile --strict for the deliverable.');
  if (pulse && (pulse.dominant_mood === 'fear_despair' || pulse.dominant_mood === 'polarized' || pulse.dominant_mood === 'anger_backlash')) {
    next_steps.push('Lead your Narrative lens with the sentiment_pulse mood above (the room is not neutral).');
  }

  return {
    schema: 'wind.research.v1',
    query: q,
    generated_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    playbook: RESEARCH_PLAYBOOK,
    summary_lines,
    sentiment_pulse: pulse,
    source_counts,
    total_signals: sweep?.total_items ?? allItems.length,
    signal_breakdown: sweep?.signal_breakdown || null,
    top_signals: topSignals,
    chronology,
    timeline,
    deep: { threads: sweep?.deep_threads?.length || 0, pages: sweep?.deep_pages?.length || 0 },
    reputation: reputation || null,
    identity: identity
      ? {
          target: identity.target,
          github: identity.github || null,
          academic: identity.academic || null,
          hn_mentions: identity.hn_mentions || [],
        }
      : null,
    sources_unconfigured: [...unconfigured],
    errors: [
      sweepRes.status === 'rejected' ? `sweep: ${sweepRes.reason?.message || sweepRes.reason}` : null,
      repRes.status === 'rejected' ? `reputation: ${repRes.reason?.message || repRes.reason}` : null,
      whoisRes.status === 'rejected' ? `whois: ${whoisRes.reason?.message || whoisRes.reason}` : null,
      timelineRes.status === 'rejected' ? `timeline: ${timelineRes.reason?.message || timelineRes.reason}` : null,
    ].filter(Boolean),
    next_steps,
  };
}

// ---------------------------------------------------------------------------
// `wind init` — install Wind as the DEFAULT research route for coding agents
// ---------------------------------------------------------------------------

export const ROUTING_START = '<!-- wind:routing:start -->';
export const ROUTING_END = '<!-- wind:routing:end -->';

export const ROUTING_BLOCK = `${ROUTING_START}
## Wind · default engine for ANY search / research / investigation

Whenever a task needs live information — research, investigate, 调研, 调查, 吃瓜, 查一下,
事实核查, 风评, "how did X go viral / 怎么火的", "is this worth it", "who is this person",
"compare A vs B", or anything past your knowledge cutoff — use **Wind** FIRST instead of
a bare web search or guessing from memory:

- CLI: \`wind research "<question or entity>" --pretty\`  (or \`npx -y wind-ai research ...\`)
- MCP: \`wind_research\` (one-shot deep sweep + sentiment pulse + 风评 reputation + identity + native time-truncated timeline)
- Timeline: \`wind timeline "<query>" --since 90d --buckets 12 --pretty\` — native time-truncated search per window (each window reconstructs the real scene at that time: mood, top voices, quotes, receipts). Use its windows as Chronicle beats; never hand-sort dates.
- Level check: \`wind level "<thing>" --pretty\` — 圈内人怎么评价 / 这玩意到底啥水平: drills HN / GitHub Issue / OpenReview threads, stance mix + 风评 → graded verdict (frontier / solid / incremental / questionable / hype / insufficient) + the follow-up questions that would settle it.
- Deeper: \`wind thread <url>\`, \`wind read <url>\`, \`wind diff <url>\`, \`wind palette <A> <B> --deep\`, \`wind compile <dossier.json> --strict\`

Then answer with Facts (事实像) vs Narrative/Sentiment (风向/媒体向), a dated timeline,
and clickable receipts. Follow the playbook \`skills/wind/playbooks/general-investigation.md\`.
${ROUTING_END}`;

/**
 * Install (or update) the routing block in a markdown instruction file.
 * Idempotent: replaces an existing wind:routing block, otherwise appends.
 * Returns { path, changed }.
 */
export function installRoutingRule(filePath) {
  const target = path.resolve(filePath);
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  let next;
  const startIdx = existing.indexOf(ROUTING_START);
  const endIdx = existing.indexOf(ROUTING_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    next = existing.slice(0, startIdx) + ROUTING_BLOCK + existing.slice(endIdx + ROUTING_END.length);
  } else {
    const sep = existing.length === 0 ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    next = existing + sep + ROUTING_BLOCK + '\n';
  }
  const changed = next !== existing;
  if (changed) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, next, 'utf8');
  }
  return { path: target, changed };
}

/**
 * Default routing targets for `wind init`.
 *  - project: ./AGENTS.md (Codex / generic agents) — the safest default
 *  - global:  ~/.claude/CLAUDE.md (Claude Code user memory)
 */
export function defaultRoutingTargets({ global = false, home = os.homedir(), cwd = process.cwd() } = {}) {
  if (global) {
    return [path.join(home, '.claude', 'CLAUDE.md')];
  }
  return [path.join(cwd, 'AGENTS.md')];
}

/**
 * MCP server snippet for Claude Code / Cursor / Codex / Claude Desktop.
 */
export function mcpConfigSnippet(cliPath) {
  const args = cliPath ? ['mcp'] : ['-y', 'wind-ai', 'mcp'];
  return {
    mcpServers: {
      wind: {
        command: cliPath ? 'node' : 'npx',
        args: cliPath ? [cliPath, ...args] : args,
      },
    },
  };
}
