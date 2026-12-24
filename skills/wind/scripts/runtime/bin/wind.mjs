#!/usr/bin/env node
/**
 * Wind.ai CLI v2.0 (`wind`) — The First Real-World Super Input Engine for AI Agents.
 *
 * Commands:
 *   wind feed [topics...] [--hours 24] [--limit 12] [--save-brief] [--pretty]
 *   wind feed like <topic> | mute <topic> | remove <topic> | profile
 *   wind watch [--interval 15] [--daily "09:00,21:00"] [--desktop] [--once] [--force-brief] [--dry-run]
 *   wind hot [--hours 24] [--top 5] [--pretty]
 *   wind sweep <query> [--deep] [--sources ...] [--since 72h] [--limit 8] [--save] [--pretty]
 *   wind thread <url-or-hn-id> [--limit 20] [--pretty]
 *   wind read <url>
 *   wind palette <targetA> [targetB] [--deep]
 *   wind diff <url-or-owner/repo>
 *   wind ledger [search <q> | graph | stats]
 *   wind whois <handle-or-repo-or-name> [--no-rep]
 *   wind rep <name-or-handle-or-org> [--limit 8]   (public reputation / 风评 with receipts)
 *   wind level <thing> [--threads 6] [--limit 8]   (insider level check: 圈内人怎么评价 / 这玩意到底啥水平)
 *   wind recent [--query <q>] [--hours 72] [--limit 30] [--pretty]
 *   wind ingest <file-or-url> [--source wechat|slack|discord|telegram|chat] [--title <title>]
 *   wind studio [--port 3399] [--open]
 *   wind compile <dossier.json> [--strict] [--out-dir <dir>] [--global] [--open]
 *   wind render <dossier.json> [--out <file.html>] [--md] [--open]
 *   wind packs [list | show <slug>] [--global]
 *   wind mcp
 *   wind doctor
 *   wind config [set <key> <value>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import {
  WIND_VERSION,
  parseArgs,
  readJsonFile,
  saveConfig,
  loadConfig,
  getSetting,
  getWindHome,
  ensureWindHome,
  slugify,
} from '../src/utils.mjs';
import { runHot } from '../src/hot.mjs';
import { runFeed, saveDailyBriefing } from '../src/feed.mjs';
import { addTopic, muteTopic, removeTopic, loadInterestProfile } from '../src/recommender.mjs';
import { runWatchTick, startWatchDaemon } from '../src/watch.mjs';
import { listConfiguredChannels } from '../src/notifier.mjs';
import { runSweep, PROVIDERS } from '../src/sweep.mjs';
import { runCatchup, saveCatchup } from '../src/catchup.mjs';
import { runTimeline, saveTimeline, extractTimelineUrls, timelineToChronicleBeats } from '../src/timeline.mjs';
import { addFeed, removeFeed, loadFeeds, fetchFeed, fetchWechatMpArticle } from '../src/providers/wechat-mp.mjs';
import { fetchThread } from '../src/thread.mjs';
import { runPalette } from '../src/palette.mjs';
import { snapshotAndDiff } from '../src/snapshot.mjs';
import { openLedger } from '../src/ledger.mjs';
import { runWhois } from '../src/whois.mjs';
import { runReputation } from '../src/reputation.mjs';
import { runLevel } from '../src/level.mjs';
import {
  runResearch,
  installRoutingRule,
  defaultRoutingTargets,
  mcpConfigSnippet,
  ROUTING_BLOCK,
} from '../src/research.mjs';
import { startMcpServer } from '../src/mcp.mjs';
import { startStudioServer } from '../src/studio/server.mjs';
import { parseChatExport } from '../src/chat-parser.mjs';
import { compileDossierHtml, compileContextPackMarkdown, validateDossier, extractSweepUrls } from '../src/compile.mjs';
import { saveCompiledPack, listPacks, readPackMarkdown } from '../src/packs.mjs';
import {
  readBrowserHistory,
  readPassiveFeed,
  appendPassiveFeed,
  detectBrowserHistoryPaths,
} from '../src/providers/local.mjs';
import { readUrl } from '../src/providers/web.mjs';

function openInBrowser(filePath) {
  const abs = path.resolve(filePath);
  if (process.platform === 'win32') {
    execFile('cmd', ['/c', 'start', '', abs], () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [abs], () => {});
  } else {
    execFile('xdg-open', [abs], () => {});
  }
}

function printHelp() {
  console.log(`
wind v${WIND_VERSION} — The First Real-World Super Input Engine for AI Agents.

USAGE
  wind <command> [args] [flags]

PROACTIVE DISCOVERY & WATCH CLOCK (ByteDance-style Feed + 7x24 Push)
  feed [topics...]            Personalized "For You" feed with Cross-Source Resonance & interest learning
    --hours <n>               Lookback window (default: 24)
    --limit <n>               Max items (default: 12)
    --save-brief              Also write a Markdown briefing to ~/.wind/briefings/
    --pretty                  Human-readable terminal stream
  feed like <topic>           Boost a topic weight in ~/.wind/interests.json
  feed mute <topic>           Mute/block a topic from your feed & watch alerts
  feed remove <topic>         Remove a topic weight
  feed profile                Show your current interest profile & learned browsing weights

  watch                       7x24 Watch Clock & Breaking Resonance Sentinel (开挂钟自动推送)
    --interval <min>          Poll interval in minutes (default: 15)
    --daily "09:00,21:00"     Local clock times for scheduled daily briefings
    --desktop                 Send native OS desktop notifications
    --once                    Run a single sentinel tick and exit (cron / CI friendly)
    --force-brief             Force generating & pushing a briefing on this tick
    --dry-run                 Test matching & formatting without POSTing webhooks

  hot                         Live Drama & Controversy Radar — Top N hottest topics right now
    --hours <n> --top <n> --pretty

DEEP INVESTIGATION & FORENSICS
  research <query>            ⭐ DEFAULT for ANY search/investigation: one-shot deep sweep + Sentiment Pulse + 风评 + identity + native timeline
    --since <window>          Recency filter (24h, 72h, 7d, 30d, 180d)
    --limit <n>               Max items per source (default: 8)
    --no-rep --no-whois       Skip the reputation block / identity probe
    --no-timeline             Skip the native time-truncated timeline (30d default)
    --timeline-since <window> Timeline span (default: --since if ≥3d, else 30d)
    --buckets <n>             Timeline window count (default auto)
    --pretty                  Human-readable research pack
  timeline <query>            🕰  Native Time-Series Timeline: time-truncated search PER WINDOW + scene reconstruction
    --since <window>          Span to slice (default 30d; 7d→daily, 30d→10 windows, 90d→12 windows)
    --from <date> --to <date> Absolute range instead of --since, e.g. --from 2026-09-12 --to 2026-10-02 (UTC dates)
    --buckets <n>             Force window count (1-48)
    --sources <list>          Comma-separated sources (hn,github,x,arxiv,reddit,web,wechat,xhs,openreview)
    --limit <n>               Max signals kept per window (default: 8)
    --save                    Also write timeline.wind.md + timeline.json to ~/.wind/timelines
    --beats                   Emit Chronicle beats (for 'wind compile --timeline') instead of the full report
    --pretty                  Human-readable window-by-window scenes
  sweep <query>               Federated live sweep (+ automatic Sentiment Pulse & World Ledger storage)
    --deep                    Auto-drill into top HN/GitHub/OpenReview comment trees & full articles!
    --sources <list>          Comma-separated sources (hn,github,arxiv,openreview,reddit,local,x,xhs,web)
    --since <window>          Recency filter, e.g. 1h, 24h, 72h, 7d
    --limit <n>               Max items per source (default: 8)
    --save --pretty

  thread <url-or-hn-id>       Deep comment tree + Sentiment Pulse (HN, GitHub Issue/PR, OpenReview, X, XHS)
  read <url>                  Direct HTML / Jina clean article text extractor (WeChat MP parser built in!)
  catchup <topic>             Offline Catch-Up Engine: 90-day world-delta Context Pack (catchup.wind.md)
    --since <window>          Window to cover (default: 90d; supports 30d, 90d, 180d)
    --limit <n>               Max milestones per window (default: 6)
    --out-dir <dir>           Output directory (default: ~/.wind/catchups)
    --pretty                  Human-readable terminal timeline
  feeds [list | add <name> <url> [tags] | remove <name> | fetch <name|url>]
                              Manage subscribed RSS/Atom feeds & WeWe-RSS WeChat MP feeds (~/.wind/feeds.json)
  palette <A> [B] [--deep]    Side-by-side Palette (with --deep AST variable-agnostic clone detection!)
  diff <url-or-owner/repo>    Snapshot & diff any URL or GitHub repo in World Ledger to catch stealth edits
  ledger [search <q>|graph|stats]  Query persistent SQLite FTS5 World Ledger & Entity Co-mention Graph
  whois <target>              GitHub (masked provenance) + Academic + HN + Public Reputation (风评) probe
    --no-rep                  Skip the reputation / 风评 sweep for a faster identity-only probe
  rep <name-or-handle-or-org> Public Reputation (风评) engine: 口碑分 + verdict badge + platform breakdown
    --limit <n>               Max signals per source (default 8)
                              Gathers HN, Web (CN+EN), 微信公众号, Reddit (+ X / 小红书 / 微博 when keys set)
                              and returns evidence-locked quotes + clickable receipts + caveats
  level <thing>               Insider Level Check (圈内人怎么评价 / 这玩意到底啥水平): deep sweep → drills into
                              HN / GitHub Issue / OpenReview threads → support vs skeptical stance mix + 风评
                              → graded verdict (frontier / solid / incremental / questionable / hype / insufficient)
                              with quotes, receipts and the follow-up questions that would settle it
    --threads <n>             Max insider threads to drill (default 6; 0 disables)
    --limit <n>               Max signals per source (default 8)
    --no-rep                  Skip the 风评 reputation block
    --pretty                  Human-readable level check

LOCAL MEMORY & WORKBENCH
  recent [--query <q>]        Read local Chrome/Edge/Brave recent history + ~/.wind/recent.jsonl
  ingest <file-or-url>        Parse WeChat/Slack/Discord/Telegram/ChatGPT/Claude chat exports or URLs into local memory
  studio [--port 3399 --open] Launch Wind Studio local interactive Web Workbench (Bloomberg-style dark UI)

DUAL-PAYLOAD COMPILER & AGENT INTEGRATION
  compile <dossier.json>      Compile Dual Payload: .wind.md (AI Pack) + dossier.html (Facts vs Narrative + PNG Cards)
    --strict                  Enforce Chronicle timeline[] + evidence-lock + anti-RLHF-slop validation
                              AND verify every receipt URL exists in the sweep result set
    --sweep <sweep.json>      Sweep output whose item URLs form the evidence set for --strict receipt verification
                              (defaults to dossier.sweep_urls + the World Ledger)
    --timeline <timeline.json> Attach a native 'wind timeline' payload: renders scene fields (mood, quote, voices)
                              in each beat and verifies beat URLs against the native timeline in --strict mode
    --out-dir <dir> --global --open
  render <dossier.json>       Render standalone dossier.html (or --md for .wind.md)
  packs [list | show <slug>]  List compiled Wind Packs or print a pack's .wind.md
  mcp                         Start zero-dependency stdio MCP server (17 native tools)
  init [--write] [--global]   Make Wind the default research route: prints/writes the CLAUDE.md / AGENTS.md routing rule + MCP config
    --write                   Write ./AGENTS.md (or --global → ~/.claude/CLAUDE.md, or --target <file>)
  doctor                      Check runtime, browsers, World Ledger, push channels & API keys
  config [set <key> <value>]  Manage ~/.wind/config.json (tikhubApiKey, twitterApiIoKey, githubToken, feishuWebhook...)

EXAMPLES
  wind feed --pretty
  wind watch --interval 15 --daily "09:00,21:00" --desktop
  wind sweep "GPT-Ada" --deep --pretty
  wind thread 50990681 --pretty
  wind palette trypear/pearai-submodule continuedev/continue --deep
  wind studio --open
`);
}

function printHotPretty(report) {
  console.log(`\n🔥 WIND HOT RADAR :: Top ${report.top.length} Live Tech Topics (last ${report.window_hours}h · ${report.duration_ms}ms)\n`);
  const srcLine = Object.entries(report.sources)
    .map(([k, v]) => (v.status === 'ok' ? `${k}:${v.count}` : `${k}:err`))
    .join(' · ');
  console.log(`  Sources : ${srcLine}\n`);

  for (const item of report.top) {
    console.log(`  #${item.rank} [${item.category}] ${item.title}`);
    console.log(`     Heat : ${item.why_hot}`);
    console.log(`     URL  : ${item.url}`);
    console.log(`     Next : ${item.next_command}\n`);
  }
}

function printFeedPretty(report) {
  console.log(`\n⚡ WIND FOR YOU FEED :: ${report.items.length} ranked from ${report.candidate_count} live candidates (${report.duration_ms}ms)\n`);
  console.log(`  Active Topics : ${(report.active_topics || []).join(', ') || '(auto)'}`);
  if (report.resonant_clusters?.length) {
    console.log(`  🔥 Resonance  : ${report.resonant_clusters.map((c) => `${c.cluster_key} (${c.sources.join('+')})`).join(' · ')}`);
  }
  console.log('');
  for (const item of report.items) {
    const badge = item.resonance?.count >= 2
      ? `🔥[${item.resonance.sources.join('+')}]`
      : `[${String(item.source || 'web').toUpperCase()}]`;
    console.log(`  #${item.rank} ${badge} ${item.title}  (score ${item.for_you_score})`);
    if (item.why_hot || item.snippet) console.log(`     ${String(item.why_hot || item.snippet).slice(0, 150)}`);
    if (item.match_reasons?.length) console.log(`     Why : ${item.match_reasons.join(' | ')}`);
    if (item.url) console.log(`     URL : ${item.url}`);
    console.log('');
  }
}

function printSweepPretty(bundle) {
  console.log(`\n⚡ WIND SWEEP${bundle.deep ? ' [DEEP]' : ''} :: "${bundle.query}" (${bundle.total_items} signals in ${bundle.duration_ms}ms)\n`);
  const srcParts = Object.entries(bundle.sources).map(([k, v]) => {
    if (v.status === 'ok') return `${k}:${v.count}`;
    if (v.status === 'unconfigured') return `${k}:off`;
    return `${k}:err`;
  });
  console.log(`  Sources : ${srcParts.join(' · ')}`);
  console.log(
    `  Signals : primary=${bundle.signal_breakdown.primary_or_launch} | pushback=${bundle.signal_breakdown.comment_pushback} | local_memory=${bundle.signal_breakdown.user_browsing_memory}`
  );
  if (bundle.sentiment_pulse) {
    console.log(`  🌊 Pulse : ${bundle.sentiment_pulse.summary_zh}`);
  }
  console.log('');

  for (const item of bundle.items.slice(0, 22)) {
    const ts = item.published_at ? item.published_at.slice(0, 16).replace('T', ' ') : 'no-date         ';
    console.log(`  [${item.source.toUpperCase()}/${item.kind}] ${ts} · ${item.title}`);
    if (item.url) console.log(`    ↳ ${item.url}`);
    if (item.snippet) console.log(`    ${item.snippet.slice(0, 180)}`);
    console.log('');
  }

  if (bundle.deep_threads?.length) {
    console.log(`  💬 Deep Threads Extracted (${bundle.deep_threads.length}):`);
    for (const dt of bundle.deep_threads) {
      console.log(`    - [${dt.source}] ${dt.title} (${dt.total_comments} comments) — ${dt.sentiment_pulse?.dominant_label_zh || ''}`);
    }
    console.log('');
  }
}

function printResearchPretty(r) {
  console.log(`\n🔎 WIND RESEARCH :: "${r.query}" (${r.total_signals} signals · ${r.duration_ms}ms · playbook: ${r.playbook})\n`);
  for (const line of r.summary_lines || []) console.log(`  ${line}`);
  if (r.source_counts) {
    console.log(`  Sources : ${Object.entries(r.source_counts).map(([k, v]) => `${k}:${v}`).join(' · ')}`);
  }
  if (r.reputation) {
    const rep = r.reputation;
    console.log(`\n  🌡️  风评 / Reputation: ${rep.reputation_score}/100 · ${rep.verdict_badge} (evidence: ${rep.evidence_strength})`);
    if (rep.summary_zh) console.log(`     ${rep.summary_zh}`);
    for (const q of (rep.representative_quotes || []).slice(0, 4)) {
      console.log(`     - [${q.stance}] "${String(q.quote || '').slice(0, 110)}" — ${q.url || ''}`);
    }
  }
  console.log('\n  📌 Top signals:');
  for (const it of (r.top_signals || []).slice(0, 12)) {
    const ts = it.published_at ? String(it.published_at).slice(0, 10) : 'no-date   ';
    console.log(`  [${String(it.source).toUpperCase()}/${it.kind || 'item'}] ${ts} · ${it.title}`);
    if (it.url) console.log(`    ↳ ${it.url}`);
  }
  if (r.chronology && (r.chronology.earliest || r.chronology.latest)) {
    console.log('\n  🧭 Chronology anchors:');
    if (r.chronology.earliest) console.log(`     earliest: ${r.chronology.earliest.published_at} [${r.chronology.earliest.source}] ${r.chronology.earliest.title}`);
    if (r.chronology.latest) console.log(`     latest  : ${r.chronology.latest.published_at} [${r.chronology.latest.source}] ${r.chronology.latest.title}`);
  }
  if (r.timeline?.windows?.length) {
    console.log(`\n  🕰  Native timeline (${r.timeline.since} · ${r.timeline.window_count} time-truncated windows):`);
    for (const w of r.timeline.windows) {
      console.log(`     ── ${w.window} · ${w.count} sig · 风向 ${w.mood.label_zh} (争议 ${w.mood.controversy_index}/100)`);
      const lead = w.top_signals?.[0];
      if (lead) console.log(`        lead: [${lead.source}] ${String(lead.title || '').slice(0, 110)}`);
      if (w.quotes?.[0]) console.log(`        💬 "${String(w.quotes[0].quote || '').slice(0, 110)}"`);
    }
  }
  if (r.sources_unconfigured?.length) console.log(`\n  🔑 Unconfigured sources: ${r.sources_unconfigured.join(', ')} (see next_steps)`);
  if (r.errors?.length) console.log(`  ⚠️  Errors: ${r.errors.join(' | ')}`);
  console.log('');
}

function printTimelinePretty(r) {
  console.log(`\n🕰  WIND NATIVE TIMELINE :: "${r.query}" (${r.since} · ${r.window_count} time-truncated windows · ${r.total_signals} signals · ${r.duration_ms}ms)\n`);
  console.log(`  ${r.summary_zh}`);
  if (r.anchors?.day0) console.log(`  🚩 Day 0 : ${r.anchors.day0.published_at} [${r.anchors.day0.source}] ${r.anchors.day0.title}`);
  if (r.anchors?.peak) console.log(`  🔥 Peak  : ${r.anchors.peak.window} · ${r.anchors.peak.count} signals · ${r.anchors.peak.mood_label_zh}`);
  if (r.anchors?.latest) console.log(`  🕒 Latest: ${r.anchors.latest.published_at} [${r.anchors.latest.source}] ${r.anchors.latest.title}`);
  if (r.inflections?.length) {
    console.log('\n  ⚡ Inflections:');
    for (const inf of r.inflections) console.log(`     - ${inf.window} [${inf.reason}] ${inf.detail}`);
  }
  console.log('');
  for (const w of r.windows) {
    console.log(`  ── ${w.window} · ${w.count} signals · 风向: ${w.mood.label_zh} (争议 ${w.mood.controversy_index}/100) · engagement ${w.engagement}`);
    console.log(`     ${w.scene_summary_zh}`);
    if (w.top_voices?.length) {
      console.log(`     Voices: ${w.top_voices.map((v) => `${v.author}${v.sources?.length ? ` (${v.sources.join('/')})` : ''}`).join(' · ')}`);
    }
    for (const s of (w.top_signals || []).slice(0, 4)) {
      console.log(`     • [${String(s.source).toUpperCase()}/${s.kind || 'item'}] ${s.title}`);
      if (s.url) console.log(`       ↳ ${s.url}`);
    }
    for (const qq of (w.quotes || []).slice(0, 1)) {
      console.log(`     💬 "${String(qq.quote || '').slice(0, 140)}" — ${qq.author || 'anon'} ${qq.url || ''}`);
    }
    console.log('');
  }
  if (r.saved?.mdPath) console.log(`  📝 Saved: ${r.saved.mdPath}\n`);
}

function printThreadPretty(t) {
  console.log(`\n💬 WIND THREAD [${String(t.source).toUpperCase()}] :: ${t.title || t.url}`);
  if (t.points !== undefined) console.log(`   Points: ${t.points} · Comments extracted: ${t.total_comments}`);
  if (t.sentiment_pulse) console.log(`   🌊 Room Mood: ${t.sentiment_pulse.summary_zh}\n`);
  for (const c of (t.comments || []).slice(0, 18)) {
    console.log(`  @${c.author || 'anon'} [${c.kind}]:`);
    console.log(`    ${String(c.snippet || '').slice(0, 300)}\n`);
  }
}

function printLevelPretty(r) {
  const v = r.verdict;
  const t = r.insider_take;
  console.log(`\n🎚️  WIND LEVEL CHECK :: "${r.query}" — ${v.label_zh} (${v.score === null ? '—' : v.score + '/100'} · confidence ${v.confidence})\n`);
  console.log(`  ${v.one_liner_zh}`);
  console.log(`  ${v.one_liner_en}`);
  console.log('\n  🧾 Why:');
  for (const line of v.rationale || []) console.log(`     - ${line}`);
  console.log(`\n  💬 Insider voices (${t.voices_total} comments from ${t.threads_scanned} threads · support ${t.stance_counts.support} / skeptical ${t.stance_counts.skeptical} / mixed ${t.stance_counts.mixed} / neutral ${t.stance_counts.neutral}):`);
  for (const voice of (r.insider_voices || []).slice(0, 12)) {
    console.log(`     [${voice.stance.toUpperCase()}] @${voice.author} (${voice.source}): "${String(voice.quote || '').slice(0, 160)}"`);
    if (voice.url) console.log(`        ↳ ${voice.url}`);
  }
  if (r.what_would_settle_it?.length) {
    console.log('\n  ❓ What would settle it (default follow-ups):');
    for (const q of r.what_would_settle_it) console.log(`     - ${q.zh}`);
  }
  if (r.follow_ups?.length) {
    console.log('\n  🛠  Drill deeper:');
    for (const c of r.follow_ups) console.log(`     $ ${c}`);
  }
  if (r.sources_unconfigured?.length) console.log(`\n  🔑 Unconfigured sources: ${r.sources_unconfigured.join(', ')} (see next_steps)`);
  if (r.errors?.length) console.log(`  ⚠️  Errors: ${r.errors.join(' | ')}`);
  console.log('');
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];

  if (cmd === 'version' || flags.version || flags.v) {
    console.log(WIND_VERSION);
    process.exit(0);
  }
  if (!cmd || cmd === 'help' || flags.help || flags.h) {
    printHelp();
    process.exit(0);
  }

  if (cmd === 'mcp') {
    startMcpServer();
    return;
  }

  if (cmd === 'studio') {
    startStudioServer({
      port: Number(flags.port) || 3399,
      host: flags.host || '127.0.0.1',
      open: Boolean(flags.open),
    });
    return;
  }

  if (cmd === 'hot') {
    const hours = Number(flags.hours) || 24;
    const top = Number(flags.top) || 5;
    const report = await runHot({ hours, top });
    if (flags.pretty) printHotPretty(report);
    else console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'feed') {
    const sub = positionals[1];
    if (sub === 'like' && positionals[2]) {
      const p = addTopic(positionals.slice(2).join(' '), Number(flags.weight) || 2.0);
      console.log(JSON.stringify({ ok: true, action: 'like', topics: p.topics }, null, 2));
      return;
    }
    if (sub === 'mute' && positionals[2]) {
      const p = muteTopic(positionals.slice(2).join(' '));
      console.log(JSON.stringify({ ok: true, action: 'mute', muted: p.muted }, null, 2));
      return;
    }
    if (sub === 'remove' && positionals[2]) {
      const p = removeTopic(positionals.slice(2).join(' '));
      console.log(JSON.stringify({ ok: true, action: 'remove', topics: p.topics }, null, 2));
      return;
    }
    if (sub === 'profile') {
      console.log(JSON.stringify(loadInterestProfile(), null, 2));
      return;
    }
    const topics = positionals.slice(1).join(',');
    const report = await runFeed({
      hours: Number(flags.hours) || 24,
      limit: Number(flags.limit) || 12,
      topics: flags.topics || topics,
      learnHistory: !flags['no-learn'],
    });
    if (flags['save-brief']) {
      const saved = saveDailyBriefing(report, { lang: flags.lang || 'zh' });
      report.briefing_path = saved.path;
    }
    if (flags.pretty) {
      printFeedPretty(report);
      if (report.briefing_path) console.log(`  📝 Saved briefing: ${report.briefing_path}\n`);
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    return;
  }

  if (cmd === 'watch') {
    const opts = {
      interval: Number(flags.interval) || 15,
      daily: flags.daily || '09:00,21:00',
      hours: Number(flags.hours) || 24,
      minScore: flags['min-score'] !== undefined ? Number(flags['min-score']) : 2.2,
      topics: flags.topics,
      desktop: Boolean(flags.desktop),
      forceBriefing: Boolean(flags['force-brief']),
      dryRun: Boolean(flags['dry-run']),
      lang: flags.lang || 'zh',
    };
    if (flags.once) {
      const res = await runWatchTick(opts);
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    await startWatchDaemon(opts);
    return;
  }

  if (cmd === 'research') {
    const query = positionals.slice(1).join(' ').trim();
    if (!query) {
      console.error('Error: `wind research <query|entity>` requires a query.');
      process.exit(1);
    }
    const report = await runResearch(query, {
      since: flags.since,
      sources: flags.sources,
      limit: Number(flags.limit) || 8,
      deep: !flags['no-deep'],
      reputation: !flags['no-rep'],
      whois: flags['no-whois'] ? false : flags.whois ? true : undefined,
      timeline: !flags['no-timeline'],
      timelineSince: flags['timeline-since'],
      buckets: flags.buckets ? Number(flags.buckets) : undefined,
    });
    if (flags.pretty) printResearchPretty(report);
    else console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'timeline') {
    const query = positionals.slice(1).join(' ').trim();
    if (!query) {
      console.error('Error: `wind timeline <query> [--since 30d]` requires a query.');
      process.exit(1);
    }
    const report = await runTimeline(query, {
      since: flags.since || flags.days || '30d',
      from: flags.from,
      to: flags.to,
      buckets: flags.buckets ? Number(flags.buckets) : undefined,
      limit: flags.limit ? Number(flags.limit) : undefined,
      sources: flags.sources,
      github: !flags['no-github'],
    });
    if (flags.save) {
      report.saved = saveTimeline(report, { outDir: flags['out-dir'] || null });
    }
    if (flags.beats) {
      console.log(JSON.stringify({
        schema: 'wind.chronicle-beats.v1',
        query,
        beats: timelineToChronicleBeats(report),
        saved: report.saved || null,
        timeline_source: { ...report, markdown: undefined },
      }, null, 2));
      return;
    }
    if (flags.pretty) printTimelinePretty(report);
    else console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'init') {
    const targets = flags.target
      ? [path.resolve(String(flags.target))]
      : defaultRoutingTargets({ global: Boolean(flags.global) });
    const mcp = mcpConfigSnippet(flags['mcp-path'] ? path.resolve(String(flags['mcp-path'])) : null);
    if (flags.write) {
      const results = targets.map((t) => installRoutingRule(t));
      console.log(JSON.stringify({ ok: true, written: results, mcp_config: mcp }, null, 2));
      return;
    }
    console.log(
      [
        '# wind init — make Wind the default route for ANY research / investigation question',
        '',
        '## 1) Add this routing rule to your agent instructions (CLAUDE.md / AGENTS.md):',
        '   wind init --write              # writes ./AGENTS.md (project)',
        '   wind init --write --global     # writes ~/.claude/CLAUDE.md (Claude Code user memory)',
        '   wind init --write --target <file>',
        '',
        ROUTING_BLOCK,
        '',
        '## 2) Mount the MCP server (17 tools, incl. wind_research + wind_timeline + wind_level):',
        JSON.stringify(mcp, null, 2),
        '',
        '## 3) Or install the Skill:',
        '   npx skills add Spearmintai/wind.ai -g',
      ].join('\n')
    );
    return;
  }

  if (cmd === 'sweep') {
    const query = positionals.slice(1).join(' ').trim();
    if (!query) {
      console.error('Error: `wind sweep <query>` requires a query.');
      process.exit(1);
    }
    const bundle = await runSweep(query, {
      sources: flags.sources,
      since: flags.since,
      limit: flags.limit,
      hours: flags.hours,
      gateway: flags.gateway,
      localOnly: Boolean(flags['local-only']),
      deep: Boolean(flags.deep),
    });
    if (flags.save) {
      const home = ensureWindHome();
      const outPath = path.join(home, 'sweeps', `${slugify(query)}.json`);
      fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
      bundle.saved_to = outPath;
    }
    if (flags.pretty) printSweepPretty(bundle);
    else console.log(JSON.stringify(bundle, null, 2));
    return;
  }

  if (cmd === 'thread') {
    const target = positionals[1];
    if (!target) {
      console.error('Error: `wind thread <url-or-hn-id>` requires a target.');
      process.exit(1);
    }
    const data = await fetchThread(target, { limit: Number(flags.limit) || 20 });
    if (flags.pretty) printThreadPretty(data);
    else console.log(JSON.stringify(data, null, 2));
    return;
  }

  if (cmd === 'read') {
    const url = positionals[1];
    if (!url) {
      console.error('Error: `wind read <url>` requires a URL.');
      process.exit(1);
    }
    const page = await readUrl(url);
    console.log(JSON.stringify(page, null, 2));
    return;
  }

  if (cmd === 'catchup') {
    const topic = positionals.slice(1).join(' ').trim();
    if (!topic) {
      console.error('Error: `wind catchup <topic> [--since 90d]` requires a topic.');
      process.exit(1);
    }
    const report = await runCatchup(topic, {
      since: flags.since || flags.days || '90d',
      limit: flags.limit,
    });
    const saved = saveCatchup(report, { outDir: flags['out-dir'] || null });
    if (flags.pretty) {
      console.log(`\n🧭 WIND CATCH-UP :: "${report.topic}" (last ${report.days}d · ${report.total_signals} signals · ${report.duration_ms}ms)\n`);
      console.log(`  🌊 Pulse : ${report.sentiment_pulse?.summary_zh || ''}`);
      console.log(`  Entities : ${(report.key_entities || []).slice(0, 10).map((e) => e.token).join(', ')}\n`);
      for (const wm of report.windows) {
        console.log(`  ── ${wm.window} (${wm.count} signals)`);
        for (const m of wm.milestones.slice(0, 6)) {
          console.log(`     • [${m.source}] ${m.title}`);
        }
        console.log('');
      }
      console.log(`  📝 Saved: ${saved.mdPath}\n`);
    } else {
      console.log(JSON.stringify({ ...report, saved }, null, 2));
    }
    return;
  }

  if (cmd === 'feeds') {
    const sub = positionals[1] || 'list';
    if (sub === 'add') {
      const feedName = positionals[2];
      const url = positionals[3];
      if (!feedName || !url) {
        console.error('Usage: wind feeds add <name> <rss-url> [tag1,tag2]');
        process.exit(1);
      }
      const data = addFeed(feedName, url, positionals[4] || '');
      console.log(JSON.stringify({ ok: true, feeds: data.feeds }, null, 2));
      return;
    }
    if (sub === 'remove' || sub === 'rm') {
      const feedName = positionals[2];
      if (!feedName) {
        console.error('Usage: wind feeds remove <name>');
        process.exit(1);
      }
      const data = removeFeed(feedName);
      console.log(JSON.stringify({ ok: true, feeds: data.feeds }, null, 2));
      return;
    }
    if (sub === 'fetch') {
      const target = positionals[2];
      if (!target) {
        console.error('Usage: wind feeds fetch <name-or-url>');
        process.exit(1);
      }
      if (/^https?:\/\//i.test(target)) {
        const items = await fetchFeed(target, { feedName: target, limit: Number(flags.limit) || 10 });
        console.log(JSON.stringify({ url: target, count: items.length, items }, null, 2));
      } else {
        const { feeds } = loadFeeds();
        const f = feeds.find((x) => x.name.toLowerCase() === target.toLowerCase());
        if (!f) {
          console.error(`Feed not found: ${target}`);
          process.exit(1);
        }
        const items = await fetchFeed(f.url, { feedName: f.name, limit: Number(flags.limit) || 10 });
        console.log(JSON.stringify({ name: f.name, url: f.url, count: items.length, items }, null, 2));
      }
      return;
    }
    console.log(JSON.stringify(loadFeeds(), null, 2));
    return;
  }

  if (cmd === 'palette') {
    const targetA = positionals[1];
    const targetB = positionals[2] || null;
    if (!targetA) {
      console.error('Error: `wind palette <targetA> [targetB]` requires at least one target.');
      process.exit(1);
    }
    const res = await runPalette(targetA, targetB, { deep: Boolean(flags.deep) });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'diff') {
    const target = positionals[1];
    if (!target) {
      console.error('Error: `wind diff <url-or-owner/repo>` requires a target.');
      process.exit(1);
    }
    const res = await snapshotAndDiff(target);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'ledger') {
    const sub = positionals[1] || 'stats';
    const ledger = await openLedger();
    if (!ledger) {
      console.error('Error: node:sqlite unavailable on this Node version (upgrade to Node 22.13+).');
      process.exit(1);
    }
    try {
      if (sub === 'stats') {
        console.log(JSON.stringify(ledger.getStats(), null, 2));
      } else if (sub === 'graph') {
        console.log(JSON.stringify(ledger.getEntityGraph({ limit: Number(flags.limit) || 40 }), null, 2));
      } else if (sub === 'search') {
        const q = positionals.slice(2).join(' ');
        const rows = ledger.searchSignals(q, { limit: Number(flags.limit) || 25, source: flags.source || null });
        console.log(JSON.stringify({ query: q, count: rows.length, signals: rows }, null, 2));
      } else {
        const rows = ledger.searchSignals(positionals.slice(1).join(' '), { limit: Number(flags.limit) || 25 });
        console.log(JSON.stringify({ query: positionals.slice(1).join(' '), count: rows.length, signals: rows }, null, 2));
      }
    } finally {
      ledger.close();
    }
    return;
  }

  if (cmd === 'whois') {
    const target = positionals.slice(1).join(' ').trim();
    if (!target) {
      console.error('Error: `wind whois <handle|repo|name>` requires a target.');
      process.exit(1);
    }
    const res = await runWhois(target, { reputation: !flags['no-rep'] });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'rep') {
    const target = positionals.slice(1).join(' ').trim();
    if (!target) {
      console.error('Error: `wind rep <name|handle|org>` requires a target.');
      process.exit(1);
    }
    const res = await runReputation(target, { limit: flags.limit ? Number(flags.limit) : undefined });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'level') {
    const target = positionals.slice(1).join(' ').trim();
    if (!target) {
      console.error('Error: `wind level <thing>` requires a target (repo, paper, product, person or claim).');
      process.exit(1);
    }
    const report = await runLevel(target, {
      since: flags.since,
      sources: flags.sources,
      limit: Number(flags.limit) || 8,
      threads: flags.threads === undefined ? undefined : Number(flags.threads),
      reputation: !flags['no-rep'],
      deep: !flags['no-deep'],
    });
    if (flags.pretty) printLevelPretty(report);
    else console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'recent') {
    const query = flags.query || flags.q || positionals.slice(1).join(' ').trim() || '';
    const hours = Number(flags.hours) || 72;
    const limit = Number(flags.limit) || 25;
    const [feed, history] = await Promise.all([
      Promise.resolve(readPassiveFeed({ query, limit })),
      readBrowserHistory({ query, hours, limit, customPath: flags.db || null }),
    ]);
    const payload = {
      schema: 'wind.recent.v1',
      query,
      hours,
      browsers_detected: detectBrowserHistoryPaths().map((b) => b.browser),
      passive_feed_count: feed.length,
      browser_history_count: history.length,
      items: [...feed, ...history].slice(0, limit),
    };
    if (flags.pretty) {
      console.log(`\n🧭 WIND RECENT MEMORY (${payload.items.length} items, last ${hours}h)\n`);
      for (const it of payload.items) {
        const ts = it.published_at ? it.published_at.slice(0, 16).replace('T', ' ') : 'no-date         ';
        console.log(`  [${it.source}] ${ts} · ${it.title}`);
        if (it.url) console.log(`    ↳ ${it.url}`);
      }
      console.log('');
    } else {
      console.log(JSON.stringify(payload, null, 2));
    }
    return;
  }

  if (cmd === 'ingest') {
    const target = positionals[1];
    if (!target) {
      console.error('Error: `wind ingest <file-or-url>` requires a path or URL.');
      process.exit(1);
    }
    if (/^https?:\/\//i.test(target)) {
      const page = await readUrl(target);
      const rec = appendPassiveFeed({
        source: flags.source || 'web_ingest',
        kind: 'captured_page',
        title: flags.title || page.title,
        url: target,
        text: page.full_text || page.snippet,
        signal_role: 'user_browsing_memory',
      });
      console.log(JSON.stringify({ ok: true, ingested: { id: rec.id, title: rec.title, chars: rec.text.length } }, null, 2));
      return;
    }

    const abs = path.resolve(target);
    if (!fs.existsSync(abs)) {
      console.error(`Error: file not found: ${abs}`);
      process.exit(1);
    }
    const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
    const parsed = parseChatExport(raw, { filename: path.basename(abs), sourceHint: flags.source || null });
    for (const sig of parsed.signals) {
      appendPassiveFeed({
        id: sig.id,
        source: sig.source,
        kind: sig.kind,
        title: flags.title ? `${flags.title} · ${sig.title}` : sig.title,
        author: sig.author,
        url: sig.url,
        text: sig.full_text || sig.snippet,
        captured_at: sig.published_at,
        signal_role: sig.signal_role,
      });
    }
    // Also index parsed chat signals in World Ledger
    try {
      const ledger = await openLedger();
      if (ledger) {
        ledger.upsertSignals(parsed.signals);
        ledger.close();
      }
    } catch {}
    console.log(JSON.stringify({
      ok: true,
      format: parsed.format,
      messages_parsed: parsed.message_count,
      chunks_indexed: parsed.signals.length,
      participants: parsed.participants.slice(0, 10),
      time_range: parsed.time_range,
      extracted_urls: parsed.extracted_urls.length,
      feed: path.join(getWindHome(), 'recent.jsonl'),
    }, null, 2));
    return;
  }

  if (cmd === 'compile') {
    const input = positionals[1];
    if (!input) {
      console.error('Error: `wind compile <dossier.json>` requires a JSON file (or `-` for stdin).');
      process.exit(1);
    }
    const raw = input === '-'
      ? JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
      : readJsonFile(path.resolve(input));
    const strict = Boolean(flags.strict);
    // Native timeline attach: `--timeline <timeline.json>` (or dossier.timeline_source / native_timeline)
    if (flags.timeline) {
      try {
        const tl = readJsonFile(path.resolve(String(flags.timeline)));
        if (!raw.timeline_source && !raw.native_timeline) raw.timeline_source = tl;
      } catch (err) {
        console.error(JSON.stringify({ ok: false, errors: [`Could not read --timeline file: ${err.message}`] }, null, 2));
        process.exit(1);
      }
    }
    // Strict receipt verification: every cited receipt URL must exist in the sweep result set.
    // Evidence set = dossier.sweep_urls/evidence_urls ∪ --sweep <sweep.json> ∪ native timeline URLs ∪ World Ledger URLs.
    let sweepUrls = [];
    if (strict) {
      if (Array.isArray(raw.sweep_urls)) sweepUrls.push(...raw.sweep_urls);
      if (Array.isArray(raw.evidence_urls)) sweepUrls.push(...raw.evidence_urls);
      const tlSource = raw.timeline_source || raw.native_timeline;
      if (tlSource && typeof tlSource === 'object') sweepUrls.push(...extractTimelineUrls(tlSource));
      if (flags.sweep) {
        try {
          sweepUrls.push(...extractSweepUrls(readJsonFile(path.resolve(String(flags.sweep)))));
        } catch (err) {
          console.error(JSON.stringify({ ok: false, errors: [`Could not read --sweep file: ${err.message}`] }, null, 2));
          process.exit(1);
        }
      }
      try {
        const ledger = await openLedger();
        if (ledger) {
          sweepUrls.push(...ledger.listSignalUrls());
          ledger.close();
        }
      } catch {
        // Ledger unavailable → dossier.sweep_urls / --sweep alone are used (or verification is skipped with a warning)
      }
    }
    const check = validateDossier(raw, { strict, sweepUrls });
    if (!check.ok) {
      console.error(JSON.stringify({ ok: false, errors: check.errors, warnings: check.warnings, receipt_verification: check.receipt_verification, timeline_verification: check.timeline_verification }, null, 2));
      process.exit(1);
    }
    const saved = saveCompiledPack(raw, {
      outDir: flags['out-dir'],
      global: Boolean(flags.global),
      slug: flags.slug,
    });
    if (flags.open) openInBrowser(saved.htmlPath);
    console.log(JSON.stringify({
      ok: true,
      slug: saved.slug,
      ai_context_pack: saved.mdPath,
      human_dossier_html: saved.htmlPath,
      dossier_json: saved.jsonPath,
      receipt_verification: check.receipt_verification,
      timeline_verification: check.timeline_verification,
      warnings: check.warnings,
    }, null, 2));
    return;
  }

  if (cmd === 'render') {
    const input = positionals[1];
    if (!input) {
      console.error('Error: `wind render <dossier.json>` requires a JSON file.');
      process.exit(1);
    }
    const absIn = path.resolve(input);
    const data = readJsonFile(absIn);
    if (flags.md) {
      const md = compileContextPackMarkdown(data);
      if (flags.out) {
        fs.writeFileSync(path.resolve(flags.out), md + '\n', 'utf8');
        console.log(JSON.stringify({ ok: true, out: path.resolve(flags.out) }));
      } else {
        process.stdout.write(md + '\n');
      }
      return;
    }
    const html = compileDossierHtml(data);
    const outPath = flags.out ? path.resolve(flags.out) : absIn.replace(/\.json$/i, '.html');
    fs.writeFileSync(outPath, html, 'utf8');
    if (flags.open) openInBrowser(outPath);
    console.log(JSON.stringify({ ok: true, out: outPath }));
    return;
  }

  if (cmd === 'packs') {
    const sub = positionals[1] || 'list';
    if (sub === 'show') {
      const slug = positionals[2];
      if (!slug) {
        console.error('Error: `wind packs show <slug>` requires a slug.');
        process.exit(1);
      }
      const pack = readPackMarkdown(slug, { global: Boolean(flags.global), outDir: flags['out-dir'] });
      process.stdout.write(pack.content);
      return;
    }
    const items = listPacks({ global: Boolean(flags.global), outDir: flags['out-dir'] });
    console.log(JSON.stringify({ count: items.length, packs: items }, null, 2));
    return;
  }

  if (cmd === 'config') {
    const sub = positionals[1];
    if (sub === 'set' && positionals[2] && positionals[3] !== undefined) {
      const updated = saveConfig({ [positionals[2]]: positionals[3] });
      const masked = Object.fromEntries(
        Object.entries(updated).map(([k, v]) => [k, /key|token|webhook/i.test(k) ? `${String(v).slice(0, 6)}••••` : v])
      );
      console.log(JSON.stringify({ ok: true, config: masked }, null, 2));
      return;
    }
    const cfg = loadConfig();
    const masked = Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [k, /key|token|webhook/i.test(k) ? `${String(v).slice(0, 6)}••••` : v])
    );
    console.log(JSON.stringify({ path: path.join(getWindHome(), 'config.json'), config: masked }, null, 2));
    return;
  }

  if (cmd === 'doctor') {
    let sqliteAvailable = false;
    let ledgerStats = null;
    try {
      await import('node:sqlite');
      sqliteAvailable = true;
      const ledger = await openLedger();
      if (ledger) {
        ledgerStats = ledger.getStats();
        ledger.close();
      }
    } catch {}
    const browsers = detectBrowserHistoryPaths();
    const feedPath = path.join(getWindHome(), 'recent.jsonl');
    const report = {
      wind_version: WIND_VERSION,
      node_version: process.version,
      platform: process.platform,
      node_sqlite_builtin: sqliteAvailable,
      wind_home: getWindHome(),
      world_ledger: ledgerStats,
      passive_feed_exists: fs.existsSync(feedPath),
      browsers_detected: browsers.map((b) => ({ browser: b.browser, path: b.file })),
      push_channels: listConfiguredChannels(),
      providers: {
        hn: 'ready (zero-auth · stories + comment trees)',
        github: getSetting('GITHUB_TOKEN', 'githubToken') ? 'ready (authenticated · 5,000 req/hr)' : 'ready (public unauthenticated · 60 req/hr)',
        arxiv_semantic_scholar: 'ready (zero-auth)',
        openreview: 'ready (zero-auth · API v2 peer reviews)',
        reddit: 'best-effort (public JSON)',
        web: getSetting('TAVILY_API_KEY', 'tavilyApiKey') ? 'ready (Tavily + Bing + Baidu + Direct HTML)' : 'ready (Bing RSS + Baidu + Direct HTML + Jina)',
        wechat_mp: `ready (0-key direct mp.weixin parser + ${loadFeeds().feeds.length} RSS feeds subscribed)`,
        x: PROVIDERS.x.isConfigured() ? 'ready (TwitterAPI.io / SocialData)' : 'unconfigured (set TWITTERAPI_IO_KEY or SOCIALDATA_API_KEY)',
        xhs_weibo: PROVIDERS.xhs.isConfigured() ? 'ready (TikHub · XHS notes+comments + Weibo)' : 'unconfigured (set TIKHUB_API_KEY)',
        we2api: getSetting('WE2API_URL', 'we2apiUrl') ? 'ready' : 'unconfigured (optional: set WE2API_URL)',
        cloud_gateway: getSetting('WIND_API_URL', 'windApiUrl') || 'local-only (zero-config)',
      },
    };
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}. Run \`wind --help\` for usage.`);
  process.exit(1);
}

main().catch((err) => {
  console.error(`Wind error: ${err.message}`);
  process.exit(1);
});
