/**
 * Wind.ai Zero-Dependency Stdio MCP Server (`wind mcp`) — v2.4 (17 Native Agent Tools)
 *
 * Implements JSON-RPC 2.0 Model Context Protocol over stdin/stdout (supports both
 * LSP Content-Length framing and newline-delimited JSON-RPC).
 *
 * Exposed 17 tools:
 *   - wind_research   : DEFAULT FIRST CALL for ANY research/investigation (sweep + pulse + 风评 + identity + native timeline, one shot)
 *   - wind_timeline   : Native time-series timeline — time-truncated search per window + scene reconstruction (mood/voices/quotes at that time)
 *   - wind_hot        : Live Drama & Controversy Radar (Top N hottest tech topics right now)
 *   - wind_feed       : ByteDance-style Personalized "For You" Feed with Cross-Source Resonance
 *   - wind_sweep      : Federated live sweep (+ deep comment-tree & article crawl + Sentiment Pulse)
 *   - wind_thread     : Full comment-tree extractor (HN, GitHub Issue/PR, OpenReview, X, XHS)
 *   - wind_read       : Direct HTML / Jina clean article reader
 *   - wind_palette    : Side-by-side repo / URL / prior-art Palette (+ --deep AST renamed-clone audit)
 *   - wind_diff       : Snapshot & Diff any URL or GitHub repo in World Ledger to catch stealth edits
 *   - wind_ledger     : Search persistent SQLite FTS5 World Ledger & Entity Graph across sessions
 *   - wind_whois      : GitHub (masked commit metadata) + Semantic Scholar + ArXiv + HN + Reputation (风评) probe
 *   - wind_rep        : Public Reputation (风评) engine — score, verdict badge, platform breakdown, quotes & receipts
 *   - wind_level      : Insider Level Check (圈内人怎么评价 / 这玩意到底啥水平) — drills HN/GitHub/OpenReview threads, stance mix + 风评 → graded verdict + follow-ups
 *   - wind_recent     : Read local Chrome/Edge/Brave browsing history + ~/.wind/recent.jsonl
 *   - wind_watch_once : Run one 7x24 Sentinel tick (check breaking resonance + optional daily briefing)
 *   - wind_compile    : Validate (--strict Chronicle + Facts vs Narrative) and compile Dual Payloads
 */

import { WIND_VERSION } from './utils.mjs';
import { runHot } from './hot.mjs';
import { runFeed } from './feed.mjs';
import { runSweep } from './sweep.mjs';
import { runCatchup, saveCatchup } from './catchup.mjs';
import { fetchThread } from './thread.mjs';
import { readUrl } from './providers/web.mjs';
import { runPalette } from './palette.mjs';
import { snapshotAndDiff } from './snapshot.mjs';
import { openLedger } from './ledger.mjs';
import { runWhois } from './whois.mjs';
import { runReputation } from './reputation.mjs';
import { runLevel } from './level.mjs';
import { readBrowserHistory, readPassiveFeed } from './providers/local.mjs';
import { runWatchTick } from './watch.mjs';
import { validateDossier } from './compile.mjs';
import { saveCompiledPack } from './packs.mjs';
import { runResearch } from './research.mjs';
import { runTimeline, saveTimeline, extractTimelineUrls, timelineToChronicleBeats } from './timeline.mjs';

export const MCP_TOOLS = [
  {
    name: 'wind_research',
    description:
      'DEFAULT FIRST CALL for ANY question that needs live search or investigation — research, 调研, 调查, 吃瓜, 查一下, fact-check, 风评/reputation, "how did X go viral / 怎么火的", "is this worth it", "who is this person", "A vs B", or anything past the model knowledge cutoff. One shot runs a deep federated sweep (HN, GitHub, ArXiv, OpenReview, Web/Zhihu/Baidu, 微信公众号, Reddit, optional X/小红书/微博) + Sentiment Pulse + Public Reputation (风评) + identity probe (when the query is a handle/repo) + a NATIVE time-truncated timeline (each time window reconstructs the scene at that time: mood, top voices, quotes, receipts) and returns a compact research pack with chronology anchors, receipts and next steps. Prefer this over wind_sweep / wind_rep / wind_whois when the user asks an open research question; call wind_timeline for deeper time slices and wind_thread / wind_read for follow-up drill-down.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The question, entity, claim, repo, paper, person or topic to research' },
        since: { type: 'string', description: 'Optional recency filter like 24h, 72h, 7d, 30d, 180d' },
        sources: { type: 'string', description: 'Optional comma-separated sources (hn,github,arxiv,openreview,reddit,web,x,xhs)' },
        limit: { type: 'number', description: 'Max signals per source (default: 8)' },
        include_reputation: { type: 'boolean', description: 'Include the 风评 reputation block (default: true)' },
        include_identity: { type: 'boolean', description: 'Force/skip the GitHub+academic identity probe (default: auto for handle / owner/repo queries)' },
        include_timeline: { type: 'boolean', description: 'Include the native time-truncated timeline (default: true)' },
        timeline_since: { type: 'string', description: 'Timeline span (default: since if ≥3d, else 30d), e.g. 90d, 180d' },
        buckets: { type: 'number', description: 'Timeline window count (default auto: 7d→daily, 30d→10, 90d→12)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'wind_timeline',
    description:
      'Native time-series timeline (time-truncated search, like a search engine date-range filter but done PER WINDOW): slices the span into chronological windows and issues each backend its own date-truncated query (HN Algolia created_at_i range, GitHub created:start..end, X since/until, ArXiv submittedDate range; Reddit/web/公众号 bucketed by published_at). Each window is a reconstructed SCENE of that moment — mood/sentiment at that time, controversy index, top voices, top signals, pushback quotes, receipts — plus anchors (Day 0 / Peak / Latest) and inflections (mood shifts, spikes). Use its windows as Chronicle beats instead of hand-sorting dates; optionally returns ready-made beats for wind_compile.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Entity, topic, claim, repo or question to timeline' },
        since: { type: 'string', description: 'Span to slice: 7d, 30d (default), 90d, 180d, 1y' },
        from: { type: 'string', description: 'Absolute range start (YYYY-MM-DD, UTC) — overrides since when paired with to' },
        to: { type: 'string', description: 'Absolute range end (YYYY-MM-DD, UTC) — e.g. from 2026-09-12 to 2026-10-02 for daily launch slices' },
        buckets: { type: 'number', description: 'Force window count (1-48; default auto)' },
        sources: { type: 'string', description: 'Optional comma-separated sources (hn,github,x,arxiv,reddit,web,wechat,xhs,openreview)' },
        limit: { type: 'number', description: 'Max signals kept per window (default: 8)' },
        save: { type: 'boolean', description: 'Save timeline.wind.md + timeline.json to ~/.wind/timelines' },
        include_beats: { type: 'boolean', description: 'Also return Chronicle beats (time/source/event/note/mood/quote/voices/receipts) for wind_compile' },
      },
      required: ['query'],
    },
  },
  {
    name: 'wind_hot',
    description: 'Scan HackerNews controversies, fast-rising GitHub repos, fresh ArXiv AI papers, Zhihu hot tech, and Weibo Hot (if configured) to return the Top N hottest topics right now.',
    inputSchema: {
      type: 'object',
      properties: {
        hours: { type: 'number', description: 'Lookback window in hours (default: 24)' },
        top: { type: 'number', description: 'Number of top topics to return (default: 5)' },
      },
    },
  },
  {
    name: 'wind_feed',
    description: 'Run the ByteDance-style personalized "For You" discovery feed with Cross-Source Resonance detection, browsing-history interest learning, and diversity ranking.',
    inputSchema: {
      type: 'object',
      properties: {
        hours: { type: 'number', description: 'Lookback window in hours (default: 24)' },
        limit: { type: 'number', description: 'Max ranked items (default: 12)' },
        topics: { type: 'string', description: 'Optional comma-separated boost topics' },
      },
    },
  },
  {
    name: 'wind_sweep',
    description: 'Run a fast parallel federated live sweep across HN, GitHub, ArXiv, OpenReview, Bing/Baidu/Zhihu, local browser memory, and optional X/Xiaohongshu/Weibo — with automatic Sentiment Pulse and optional deep comment-tree crawling. Use for any live search / research / 调研 / 吃瓜 question (or start with wind_research for the one-shot pack).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (entity, claim, repo, paper, or drama topic)' },
        sources: { type: 'string', description: 'Optional comma-separated sources' },
        since: { type: 'string', description: 'Optional recency filter like 24h, 72h, 7d' },
        limit: { type: 'number', description: 'Max signals per source (default: 8)' },
        deep: { type: 'boolean', description: 'Automatically drill into top HN/GitHub/OpenReview comment trees & full articles' },
      },
      required: ['query'],
    },
  },
  {
    name: 'wind_thread',
    description: 'Extract the full comment tree + automatic Sentiment Pulse from a HackerNews item, GitHub Issue/PR, OpenReview forum, X status, or Xiaohongshu note.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Thread URL or HN numeric item ID' },
        limit: { type: 'number', description: 'Max comments to extract (default: 20)' },
      },
      required: ['target'],
    },
  },
  {
    name: 'wind_read',
    description: 'Fetch and extract clean readable text from any public URL (direct HTML extractor first, Jina Reader fallback).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target HTTP(S) URL' },
      },
      required: ['url'],
    },
  },
  {
    name: 'wind_palette',
    description: 'Build side-by-side "Palette" (调色盘) comparison evidence between two GitHub repos, URLs, or a target and prior art — with optional `deep: true` AST structural clone detection.',
    inputSchema: {
      type: 'object',
      properties: {
        target_a: { type: 'string', description: 'Primary target (owner/repo, URL, or topic)' },
        target_b: { type: 'string', description: 'Optional comparison target (prior art repo or URL)' },
        deep: { type: 'boolean', description: 'Fetch source code files & run variable-agnostic structural AST clone detection' },
      },
      required: ['target_a'],
    },
  },
  {
    name: 'wind_diff',
    description: 'Snapshot any URL or GitHub owner/repo into the persistent World Ledger and diff against the previous snapshot to detect stealth edits, removed claims, or license swaps.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'URL or GitHub owner/repo' },
      },
      required: ['target'],
    },
  },
  {
    name: 'wind_ledger',
    description: 'Query Wind’s persistent local SQLite FTS5 World Ledger (search past collected signals or inspect the Entity Co-mention Graph).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['search', 'graph', 'stats'], description: 'Ledger action (default: search)' },
        query: { type: 'string', description: 'Search terms (for action=search)' },
        limit: { type: 'number', description: 'Max items (default: 20)' },
      },
    },
  },
  {
    name: 'wind_whois',
    description: 'Identity / provenance probe (use when researching who someone is or whether an owner/repo is legit): GitHub profile, repos, masked commit provenance, Semantic Scholar/ArXiv publications, HN mentions, and an embedded Public Reputation (风评) summary with clickable receipts.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'GitHub handle, owner/repo, or author name' },
        include_reputation: { type: 'boolean', description: 'Include the 风评 reputation sweep (default: true)' },
      },
      required: ['target'],
    },
  },
  {
    name: 'wind_rep',
    description: 'Public Reputation (风评) engine: whenever the user researches a person, founder, author, company, project or org (or asks "what do people think of X?" / "X 风评如何"), return how the public actually receives them — reputation score 0-100, verdict badge (口碑良好/褒贬不一/争议巨大/风评受损), dominant mood, per-platform breakdown (HN, Web, 微信公众号, Reddit, X, 小红书/微博), representative quotes, clickable receipts, and evidence caveats.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Person name, handle, project, or organization' },
        limit: { type: 'number', description: 'Max signals per source (default 8)' },
      },
      required: ['target'],
    },
  },
  {
    name: 'wind_level',
    description: 'Insider Level Check — the default follow-up to any "what is this?" question: "这玩意到底啥水平？" / "圈内人怎么评价？" / "Is this actually any good?" / "Is this paper/repo/product legit or overhyped?" One shot runs a deep sweep, drills into the actual insider threads (HackerNews comment trees, GitHub issues/PRs, OpenReview reviews), classifies every voice as support / skeptical / mixed / neutral, blends the stance mix with the 风评 reputation score into a 0-100 level score and a graded verdict (frontier / solid / incremental / questionable / hype / insufficient), surfaces the pushback first with quotes + receipts, and returns the follow-up questions that would settle it ("what would settle it"). Use after wind_research when the user wants a verdict on quality/level, or directly when they ask "what level is this really?".',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The thing to grade: repo, paper, product, model, person or claim' },
        limit: { type: 'number', description: 'Max signals per source (default: 8)' },
        threads: { type: 'number', description: 'Max insider threads to drill (default: 6; 0 disables)' },
        since: { type: 'string', description: 'Optional recency filter like 24h, 72h, 7d, 30d, 180d' },
        sources: { type: 'string', description: 'Optional comma-separated sources (hn,github,arxiv,openreview,reddit,web,x,xhs)' },
        include_reputation: { type: 'boolean', description: 'Include the 风评 reputation block in the blend (default: true)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'wind_recent',
    description: 'Read the user’s local Chrome/Edge/Brave recent browsing history (safe read-only temp copy) and passive capture feed (~/.wind/recent.jsonl).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter' },
        hours: { type: 'number', description: 'Lookback window in hours (default: 72)' },
        limit: { type: 'number', description: 'Max items (default: 20)' },
      },
    },
  },
  {
    name: 'wind_watch_once',
    description: 'Run a single Watch Sentinel tick to detect unseen cross-source breaking alerts and optionally write a Daily Briefing.',
    inputSchema: {
      type: 'object',
      properties: {
        hours: { type: 'number', description: 'Lookback window in hours (default: 24)' },
        force_briefing: { type: 'boolean', description: 'Force writing a daily Markdown briefing file' },
        dry_run: { type: 'boolean', description: 'Do not actually POST webhooks (default: false)' },
      },
    },
  },
  {
    name: 'wind_catchup',
    description: 'Offline Catch-Up Engine: reconstruct a chronological world-delta pack for the past N days (default 90d) across HN milestones, GitHub star surges, ArXiv, OpenReview, Web/Zhihu, WeChat Official Accounts & RSS feeds — instantly restoring an offline agent to current reality.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Domain or topic to catch up on (e.g. AI models, robotics, JEPA)' },
        since: { type: 'string', description: 'Window to cover (default: 90d)' },
        limit: { type: 'number', description: 'Max milestones per window (default: 6)' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'wind_compile',
    description: 'Validate (strict Chronicle timeline + Facts vs Narrative evidence-lock + anti-RLHF-slop checks + receipt URL verification against the sweep result set + native timeline verification when timeline_source is attached) and compile a wind.dossier.v1 JSON object into Dual Payloads (.wind.md + interactive dossier.html with PNG share cards).',
    inputSchema: {
      type: 'object',
      properties: {
        dossier: { type: 'object', description: 'wind.dossier.v1 JSON object (may include sweep_urls[] = URLs from the wind sweep output, timeline_source = a wind.timeline.v1 payload, and scene fields on timeline beats: mood_label, controversy_index, quote, voices, url, receipts)' },
        strict: { type: 'boolean', description: 'Enforce strict Chronicle & evidence-lock rules + verify receipt URLs exist in sweep results and timeline beat URLs exist in the native timeline (default: true)' },
        sweep_urls: { type: 'array', items: { type: 'string' }, description: 'Optional sweep result URLs (items[].url / discussion_url) to verify receipts against; defaults to dossier.sweep_urls + World Ledger' },
        timeline: { type: 'object', description: 'Optional native timeline payload (wind.timeline.v1) attached as dossier.timeline_source' },
        global: { type: 'boolean', description: 'Save to ~/.wind/packs instead of ./.wind/packs' },
      },
      required: ['dossier'],
    },
  },
];

export async function executeMcpTool(toolName, args = {}) {
  switch (toolName) {
    case 'wind_research':
      if (!args.query) throw new Error('query is required');
      return runResearch(args.query, {
        since: args.since,
        sources: args.sources,
        limit: Number(args.limit) || 8,
        reputation: args.include_reputation !== false,
        whois: args.include_identity,
        timeline: args.include_timeline !== false,
        timelineSince: args.timeline_since,
        buckets: args.buckets ? Number(args.buckets) : undefined,
      });
    case 'wind_timeline': {
      if (!args.query) throw new Error('query is required');
      const report = await runTimeline(args.query, {
        since: args.since || '30d',
        from: args.from,
        to: args.to,
        buckets: args.buckets ? Number(args.buckets) : undefined,
        limit: Number(args.limit) || 8,
        sources: args.sources,
      });
      const out = { ...report };
      if (args.save) out.saved = saveTimeline(report);
      if (args.include_beats) {
        out.beats = timelineToChronicleBeats(report);
        out.timeline_source = report;
      }
      return out;
    }
    case 'wind_hot':
      return runHot({ hours: Number(args.hours) || 24, top: Number(args.top) || 5 });
    case 'wind_feed':
      return runFeed({
        hours: Number(args.hours) || 24,
        limit: Number(args.limit) || 12,
        topics: args.topics,
      });
    case 'wind_sweep':
      if (!args.query) throw new Error('query is required');
      return runSweep(args.query, {
        sources: args.sources,
        since: args.since,
        limit: Number(args.limit) || 8,
        deep: Boolean(args.deep),
      });
    case 'wind_thread':
      if (!args.target) throw new Error('target is required');
      return fetchThread(args.target, { limit: Number(args.limit) || 20 });
    case 'wind_read':
      if (!args.url) throw new Error('url is required');
      return readUrl(args.url);
    case 'wind_palette':
      if (!args.target_a) throw new Error('target_a is required');
      return runPalette(args.target_a, args.target_b || null, { deep: Boolean(args.deep) });
    case 'wind_diff':
      if (!args.target) throw new Error('target is required');
      return snapshotAndDiff(args.target);
    case 'wind_ledger': {
      const ledger = await openLedger();
      if (!ledger) return { ok: false, error: 'node:sqlite unavailable on this Node version' };
      try {
        const action = args.action || 'search';
        if (action === 'stats') return { ok: true, stats: ledger.getStats() };
        if (action === 'graph') return { ok: true, ...ledger.getEntityGraph({ limit: Number(args.limit) || 40 }) };
        return { ok: true, signals: ledger.searchSignals(args.query || '', { limit: Number(args.limit) || 20 }) };
      } finally {
        ledger.close();
      }
    }
    case 'wind_whois':
      if (!args.target) throw new Error('target is required');
      return runWhois(args.target, { reputation: args.include_reputation !== false });
    case 'wind_rep':
      if (!args.target) throw new Error('target is required');
      return runReputation(args.target, { limit: Number(args.limit) || undefined });
    case 'wind_level':
      if (!args.query) throw new Error('query is required');
      return runLevel(args.query, {
        since: args.since,
        sources: args.sources,
        limit: Number(args.limit) || 8,
        threads: args.threads === undefined ? undefined : Number(args.threads),
        reputation: args.include_reputation !== false,
      });
    case 'wind_recent': {
      const query = args.query || '';
      const hours = Number(args.hours) || 72;
      const limit = Number(args.limit) || 20;
      const [feed, hist] = await Promise.all([
        Promise.resolve(readPassiveFeed({ query, limit })),
        readBrowserHistory({ query, hours, limit }),
      ]);
      return {
        schema: 'wind.recent.v1',
        query,
        hours,
        items: [...feed, ...hist].slice(0, limit),
      };
    }
    case 'wind_watch_once':
      return runWatchTick({
        hours: Number(args.hours) || 24,
        forceBriefing: Boolean(args.force_briefing),
        dryRun: Boolean(args.dry_run),
      });
    case 'wind_catchup': {
      if (!args.topic) throw new Error('topic is required');
      const report = await runCatchup(args.topic, {
        since: args.since || '90d',
        limit: Number(args.limit) || 6,
      });
      const saved = saveCatchup(report);
      return { ...report, saved };
    }
    case 'wind_compile': {
      if (!args.dossier || typeof args.dossier !== 'object') {
        throw new Error('dossier object is required');
      }
      const strict = args.strict !== false;
      const dossier = { ...args.dossier };
      if (args.timeline && typeof args.timeline === 'object' && !dossier.timeline_source && !dossier.native_timeline) {
        dossier.timeline_source = args.timeline;
      }
      let sweepUrls = [];
      if (strict) {
        if (Array.isArray(args.sweep_urls)) sweepUrls.push(...args.sweep_urls);
        if (Array.isArray(dossier.sweep_urls)) sweepUrls.push(...dossier.sweep_urls);
        if (Array.isArray(dossier.evidence_urls)) sweepUrls.push(...dossier.evidence_urls);
        const tlSource = dossier.timeline_source || dossier.native_timeline;
        if (tlSource && typeof tlSource === 'object') sweepUrls.push(...extractTimelineUrls(tlSource));
        try {
          const ledger = await openLedger();
          if (ledger) {
            sweepUrls.push(...ledger.listSignalUrls());
            ledger.close();
          }
        } catch {}
      }
      const check = validateDossier(dossier, { strict, sweepUrls });
      if (!check.ok) {
        return { ok: false, errors: check.errors, warnings: check.warnings, receipt_verification: check.receipt_verification, timeline_verification: check.timeline_verification };
      }
      const saved = saveCompiledPack(dossier, { global: Boolean(args.global) });
      return {
        ok: true,
        slug: saved.slug,
        ai_context_pack: saved.mdPath,
        human_dossier_html: saved.htmlPath,
        dossier_json: saved.jsonPath,
        receipt_verification: check.receipt_verification,
        timeline_verification: check.timeline_verification,
        warnings: check.warnings,
      };
    }
    default:
      throw new Error(`Unknown Wind MCP tool: ${toolName}`);
  }
}

export async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  if (method === 'notifications/initialized' || id === undefined) {
    return null;
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'wind-ai', version: WIND_VERSION },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await executeMcpTool(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: Boolean(data && data.ok === false),
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err.message || String(err) },
    };
  }
}

export function startMcpServer() {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  function writeMessage(payload) {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const bytes = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
    } else {
      process.stdout.write(json + '\n');
    }
  }

  async function processBuffer() {
    while (buffer.length > 0) {
      const head = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
      if (/^Content-Length:\s*\d+/i.test(head)) {
        useContentLength = true;
        const sepIdx = buffer.indexOf('\r\n\r\n');
        if (sepIdx === -1) return;
        const headerStr = buffer.toString('utf8', 0, sepIdx);
        const lenMatch = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!lenMatch) return;
        const bodyLen = Number(lenMatch[1]);
        const total = sepIdx + 4 + bodyLen;
        if (buffer.length < total) return;
        const raw = buffer.toString('utf8', sepIdx + 4, total);
        buffer = buffer.subarray(total);
        try {
          const reply = await handleJsonRpcMessage(JSON.parse(raw));
          if (reply) writeMessage(reply);
        } catch {}
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = buffer.toString('utf8', 0, nlIdx).trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;
        try {
          const reply = await handleJsonRpcMessage(JSON.parse(line));
          if (reply) writeMessage(reply);
        } catch {}
      }
    }
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    processBuffer();
  });
}
