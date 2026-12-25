import test from 'node:test';
import * as xProvider from '../src/providers/x.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { slugify, parseSinceSeconds, stripHtml, escapeHtml, WIND_VERSION, isExactTokenQuery, textHasToken, queryRelevance, extractQueryTerms } from '../src/utils.mjs';
import { compileContextPackMarkdown, compileDossierHtml, validateDossier, normalizeReceiptUrl, verifyReceiptUrls, extractSweepUrls } from '../src/compile.mjs';
import { saveCompiledPack, listPacks, readPackMarkdown } from '../src/packs.mjs';
import { appendPassiveFeed, readPassiveFeed } from '../src/providers/local.mjs';
import {
  parseBingPubDate,
  parseBingRss,
  parseBingHtml,
  parseBaiduHtml,
  extractReadableFromHtml,
  scoreQueryRelevance,
  parseGithubReadTarget,
  extractHtmlMeta,
} from '../src/providers/web.mjs';
import * as redditProvider from '../src/providers/reddit.mjs';
import { buildArxivQuery, filterArxivRelevance, buildArxivDateFilter } from '../src/providers/arxiv.mjs';
import { buildXTimeQuery } from '../src/providers/x.mjs';
import {
  parseTimelineDays,
  buildTimelineWindows,
  timeTruncatedQuery,
  runTimeline,
  compactTimeline,
  buildWindowScene,
  timelineToChronicleBeats,
  compileTimelineMarkdown,
  extractTimelineUrls,
  engagementScore,
} from '../src/timeline.mjs';
import { canonicalUrl, scoreSignal, rankAndDedupeSignals } from '../src/sweep.mjs';
import { scoreHnControversy } from '../src/hot.mjs';
import { handleJsonRpcMessage, MCP_TOOLS } from '../src/mcp.mjs';
import { createGatewayServer, getOrCreateBridgeToken, LruCache, RateLimiter } from '../gateway/server.mjs';
import { AccountStore, parseRedeemCodes } from '../gateway/accounts.mjs';
import {
  DEFAULT_CREDIT_PACKS,
  createStripeCheckoutSession,
  extractStripeTopup,
  parseCreditPacks,
  signStripeWebhook,
  verifyStripeSignature,
} from '../gateway/payments.mjs';
import { runReputation, summarizeReputation, classifyValence } from '../src/reputation.mjs';
import {
  runResearch,
  looksLikeEntity,
  installRoutingRule,
  defaultRoutingTargets,
  mcpConfigSnippet,
  ROUTING_START,
  ROUTING_END,
} from '../src/research.mjs';
import { runLevel, pickThreadTargets, gradeForScore, LEVEL_GRADES } from '../src/level.mjs';
import { openLedger } from '../src/ledger.mjs';
import { analyzeSentimentPulse, classifyMood } from '../src/sentiment.mjs';
import { computeLineDiff, snapshotAndDiff } from '../src/snapshot.mjs';
import {
  addTopic,
  muteTopic,
  recordFeedback,
  learnFromBrowserHistory,
  detectCrossSourceResonance,
  rankForYouFeed,
} from '../src/recommender.mjs';
import { formatBriefingMarkdown, dispatchPush } from '../src/notifier.mjs';
import { parseDailySlots, shouldFireDailySlot, runWatchTick } from '../src/watch.mjs';
import { compareCodeFiles, compareFileSets } from '../src/ast-diff.mjs';
import { detectChatFormat, parseChatExport } from '../src/chat-parser.mjs';
import { createStudioServer, renderStudioHtml } from '../src/studio/server.mjs';
import { isWechatMpUrl, parseWechatMpHtml, parseRssXml, addFeed, loadFeeds } from '../src/providers/wechat-mp.mjs';
import { buildCatchupWindows, compileCatchupMarkdown, runCatchup } from '../src/catchup.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'wind.mjs');

test('X: Sorsa keeps search, timelines and thread metrics in the same format', async (t) => {
  const saved = process.env.WIND_SORSA_API_KEY;
  process.env.WIND_SORSA_API_KEY = 'mock-sorsa';
  t.after(() => {
    if (saved === undefined) delete process.env.WIND_SORSA_API_KEY;
    else process.env.WIND_SORSA_API_KEY = saved;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push([url, opts.method, opts.headers.ApiKey, opts.headers['X-API-Key'], JSON.parse(opts.body)]);
    return Response.json({ tweets: [{
      id: '12345678901', user: { username: 'wind' }, full_text: 'sample', likes_count: 7, view_count: 32,
    }] });
  });
  const [hit] = await xProvider.search('sample', { mode: 'top' });
  assert.equal(hit.url, 'https://x.com/wind/status/12345678901');
  assert.equal(hit.metrics.likes, 7);
  assert.equal(hit.metrics.views, 32);
  await xProvider.fetchUserTimeline('@wind');
  const thread = await xProvider.fetchTweetThread('12345678901');
  assert.deepEqual(thread.comments.map((item) => item.kind), ['comment', 'quote_tweet']);
  assert.deepEqual(calls, [
    ['search-tweets', { query: 'sample', order: 'popular' }],
    ['user-tweets', { username: 'wind', type: 'posts' }],
    ['comments', { tweet_link: '12345678901' }],
    ['quotes', { tweet_link: '12345678901' }],
  ].map(([path, body]) => [`https://api.sorsa.io/v3/${path}`, 'POST', 'mock-sorsa', undefined, body]));
});

test('utils: slugify, parseSinceSeconds, stripHtml, escapeHtml', () => {
  assert.equal(slugify('Hello World!! Test'), 'hello-world-test');
  assert.equal(slugify('测试 调色盘 v1'), '测试-调色盘-v1');
  assert.equal(parseSinceSeconds('24h'), 86400);
  assert.equal(parseSinceSeconds('7d'), 7 * 86400);
  assert.equal(parseSinceSeconds('bad'), null);
  assert.equal(stripHtml('<p>Hello <b>Wind</b> &amp; AI</p>'), 'Hello Wind & AI');
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});

test('arxiv precision: AND query builder & cross-domain astronomy filter', () => {
  const built = buildArxivQuery('Junhan Sun JEPA');
  assert.equal(built.mode, 'search');
  assert.match(built.query, /AND/);
  assert.match(built.query, /all:JEPA/);

  const idBuilt = buildArxivQuery('arXiv 2611.21596 SADL');
  assert.equal(idBuilt.mode, 'id');
  assert.equal(idBuilt.id, '2611.21596');

  const mixed = [
    {
      title: 'Secular Parallax of the Sun in Gaia DR4',
      author: 'Astronomer A',
      snippet: 'The Sun motion relative to distant stars...',
      metrics: { categories: ['astro-ph.GA'] },
    },
    {
      title: 'SADL: Demand-Supply Geometry of JEPA Collapse',
      author: 'Junhan Sun',
      snippet: 'JEPA world models suffer from representation collapse...',
      metrics: { categories: ['cs.RO', 'cs.LG'] },
    },
  ];
  const filtered = filterArxivRelevance(mixed, ['JEPA', 'Junhan', 'Sun']);
  assert.equal(filtered.length, 1);
  assert.match(filtered[0].title, /SADL/);
});

test('sweep ranking & canonicalUrl dedupe', () => {
  assert.equal(
    canonicalUrl('https://twitter.com/DavidSunok47/status/123/?utm_source=x&s=20'),
    'x.com/davidsunok47/status/123'
  );
  const items = [
    {
      source: 'web',
      kind: 'article',
      id: '1',
      title: 'Unrelated K-pop bio',
      url: 'https://example.com/kpop',
      snippet: 'Boyband profile',
      published_at: '2025-01-01T00:00:00Z',
      signal_role: 'web_context',
    },
    {
      source: 'github',
      kind: 'issue',
      id: '2',
      title: 'JEPA collapse replication issue',
      url: 'https://github.com/zju3dv/INTACT-JEPA/issues/16?utm_source=test',
      snippet: 'Junhan Sun JEPA clean training path does not reproduce',
      published_at: new Date().toISOString(),
      metrics: { comments: 12 },
      signal_role: 'comment_pushback',
    },
    {
      source: 'hn',
      kind: 'story',
      id: '3',
      title: 'JEPA replication',
      url: 'https://github.com/zju3dv/INTACT-JEPA/issues/16',
      snippet: 'short',
      published_at: new Date().toISOString(),
      signal_role: 'primary_or_launch',
    },
  ];
  const ranked = rankAndDedupeSignals(items, 'Junhan Sun JEPA');
  assert.equal(ranked.length, 2, 'Should deduplicate canonical GitHub issue URL');
  assert.equal(ranked[0].id, '2', 'Relevant recent pushback should rank first');
  assert.ok(scoreSignal(items[1], 'Junhan Sun JEPA') > scoreSignal(items[0], 'Junhan Sun JEPA'));
});

test('hot controversy radar scoring rewards debate ratio & freshness', () => {
  const controversial = scoreHnControversy(100, 180, 2);
  const quiet = scoreHnControversy(100, 10, 2);
  const stale = scoreHnControversy(100, 180, 96);
  assert.ok(controversial > quiet);
  assert.ok(controversial > stale);
});

test('sentiment pulse engine proactively detects fear/despair & polarization (EN + ZH)', () => {
  assert.equal(classifyMood('A bit depressing. Two-tier AI, closed models, not for plebs like us.').mood, 'fear_despair');
  assert.equal(classifyMood('没实锤，仅凭猜测，完全复现不了').mood, 'skepticism_critique');

  const pulse = analyzeSentimentPulse([
    { source: 'hn', kind: 'comment', author: 'a', snippet: 'A bit depressing. The public will no longer use the best models. Two-tier AI for plebs.' },
    { source: 'hn', kind: 'comment', author: 'b', snippet: 'Yes I am shook, doomed and terrified of being replaced.' },
    { source: 'zhihu', kind: 'comment', author: 'c', snippet: '普通人彻底绝望，被锁进VIP房，焦虑炸裂' },
  ]);
  assert.equal(pulse.dominant_mood, 'fear_despair');
  assert.ok(pulse.controversy_index >= 40);
  assert.ok(pulse.top_pushback_quotes.length >= 2);
  assert.match(pulse.summary_zh, /恐惧与绝望/);
});

test('world ledger (SQLite FTS5) & snapshot diff catch stealth edits', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-ledger-'));
  const dbPath = path.join(tmpDir, 'ledger.sqlite');
  try {
    const ledger = await openLedger(dbPath);
    if (!ledger) return; // skip gracefully on Node < 22.5 without node:sqlite

    const res = ledger.upsertSignals([
      {
        id: 'hn-1',
        source: 'hn',
        kind: 'comment',
        title: 'OpenAI Voyager GPT-Ada discussion',
        author: 'alice',
        url: 'https://github.com/deepseek-ai/DeepSeek-R1',
        snippet: 'Mentioning @DavidSunok47 and arXiv:2611.21596 in two-tier AI debate',
        published_at: new Date().toISOString(),
      },
    ]);
    assert.equal(res.upserted, 1);

    const hits = ledger.searchSignals('Voyager');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, 'hn-1');

    const graph = ledger.getEntityGraph();
    assert.ok(graph.entities.some((e) => e.type === 'repo' && e.name === 'deepseek-ai/DeepSeek-R1'));
    assert.ok(graph.entities.some((e) => e.type === 'paper' && e.name === 'arXiv:2611.21596'));
    ledger.close();

    // Snapshot & stealth-edit diff
    const d1 = await snapshotAndDiff('https://example.com/pricing', {
      dbPath,
      contentOverride: 'Free forever\nApache-2.0 License\nOpen weights',
      titleOverride: 'Pricing v1',
    });
    assert.equal(d1.is_first_snapshot, true);

    const d2 = await snapshotAndDiff('https://example.com/pricing', {
      dbPath,
      contentOverride: 'Enterprise invite-only\nCustom Proprietary License\nOpen weights',
      titleOverride: 'Pricing v2',
    });
    assert.equal(d2.changed, true);
    assert.equal(d2.diff.added_count, 2);
    assert.equal(d2.diff.removed_count, 2);
    assert.ok(d2.diff.removed.includes('Apache-2.0 License'));

    const lineDiff = computeLineDiff('a\nb', 'a\nc');
    assert.deepEqual(lineDiff.added, ['c']);
    assert.deepEqual(lineDiff.removed, ['b']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ByteDance-style recommender: interest learning, mute filter, cross-source resonance & watch clock', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-rec-'));
  const profilePath = path.join(tmpDir, 'interests.json');
  const historyPath = path.join(tmpDir, 'push-history.json');
  const briefingDir = path.join(tmpDir, 'briefings');

  try {
    addTopic('gpt-ada', 2.5, profilePath);
    muteTopic('crypto', profilePath);
    recordFeedback({ title: 'World Models Robotics Breakthrough', url: 'https://example.com/seen' }, 'like', profilePath);
    const learned = learnFromBrowserHistory([
      { title: 'DeepSeek R1 architecture notes' },
      { title: 'DeepSeek R1 benchmark breakdown' },
    ], profilePath);
    assert.ok(learned.auto_learned.deepseek > 0);

    const candidates = [
      { source: 'hn', title: 'OpenAI launches GPT-Ada Voyager invite-only', url: 'https://a.com/1', heat_score: 7.5, metrics: { controversy_ratio: 1.1 } },
      { source: 'zhihu', title: '如何评价 OpenAI GPT-Ada 锁进 VIP 房', url: 'https://zhihu.com/q/1', heat_score: 6.2 },
      { source: 'github', title: 'crypto-scam-coin-bot', url: 'https://github.com/x/crypto', heat_score: 9.0 },
      { source: 'arxiv', title: 'Unrelated Quantum Optics Note', url: 'https://arxiv.org/abs/9999.00001', heat_score: 3.0 },
    ];

    const resCluster = detectCrossSourceResonance(candidates);
    assert.ok(resCluster.resonant_clusters.some((c) => c.cluster_key === 'gpt-ada' || c.cluster_key === 'openai'));

    const ranked = rankForYouFeed(candidates, learned, { limit: 5 });
    assert.ok(!ranked.items.some((i) => i.title.includes('crypto')), 'Muted topic must be filtered out');
    assert.ok(ranked.items[0].title.includes('GPT-Ada'), 'Resonant watched topic should rank #1');
    assert.ok(ranked.items[0].resonance.count >= 2);

    // Watch clock slot parsing & deduplicated sentinel tick
    const slots = parseDailySlots('09:00,21:30');
    assert.equal(slots.length, 2);
    const fireCheck = shouldFireDailySlot(slots, new Date(2026, 11, 22, 9, 5), {});
    assert.equal(fireCheck.fire, true);
    assert.equal(fireCheck.slot.label, '09:00');

    const md = formatBriefingMarkdown({ items: ranked.items, resonant_clusters: ranked.resonant_clusters });
    assert.match(md, /跨平台共振/);

    const dryDeliveries = await dispatchPush({ title: 'Test', markdown: md, items: ranked.items }, { feishuWebhook: 'https://example.com/hook', dryRun: true });
    assert.equal(dryDeliveries[0].channel, 'feishu');
    assert.equal(dryDeliveries[0].dry_run, true);

    let pushes = 0;
    const tick1 = await runWatchTick({
      daily: '09:00',
      now: new Date(2026, 11, 22, 9, 5),
      historyPath,
      briefingDir,
      feedImpl: async () => ({ items: ranked.items, resonant_clusters: ranked.resonant_clusters, candidate_count: 4 }),
      pushImpl: async () => { pushes += 1; return [{ channel: 'mock', ok: true }]; },
    });
    assert.ok(tick1.new_alerts_count >= 1);
    assert.ok(tick1.daily_briefing && fs.existsSync(tick1.daily_briefing.path));
    assert.equal(pushes, 2, 'Should dispatch both daily briefing and breaking resonance alert');

    // Second tick immediately after must deduplicate both alerts and daily slot!
    const tick2 = await runWatchTick({
      daily: '09:00',
      now: new Date(2026, 11, 22, 9, 10),
      historyPath,
      briefingDir,
      feedImpl: async () => ({ items: ranked.items, resonant_clusters: ranked.resonant_clusters, candidate_count: 4 }),
      pushImpl: async () => { pushes += 1; return [{ channel: 'mock', ok: true }]; },
    });
    assert.equal(tick2.new_alerts_count, 0, 'Duplicate alerts must not re-fire');
    assert.equal(tick2.daily_briefing, null, 'Daily slot must fire at most once per day');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AST structural code normalizer detects variable-renamed clones', () => {
  const original = `
    // Original Apache-2.0 autocomplete engine
    export async function fetchCompletions(editorState, prefixText, maxTokens) {
      if (!prefixText || prefixText.length < 3) return [];
      const payload = { prompt: prefixText, limit: maxTokens };
      try {
        const response = await requestApi("/v1/complete", payload);
        return response.items.filter((item) => item.score > 0.5);
      } catch (err) {
        return [];
      }
    }
  `;
  const renamedClone = `
    /* Totally built from scratch proprietary AI engine */
    export async function getSuggestions(docCtx, cursorInput, tokenCap) {
      if (!cursorInput || cursorInput.length < 3) return [];
      const body = { query: cursorInput, cap: tokenCap };
      try {
        const res = await callBackend("/api/suggest", body);
        return res.results.filter((x) => x.rank > 0.5);
      } catch (e) {
        return [];
      }
    }
  `;
  const cmp = compareCodeFiles(original, renamedClone, { nameA: 'continue.ts', nameB: 'wrapper.ts' });
  assert.ok(cmp.structural_similarity >= 0.8, `Expected high structural similarity, got ${cmp.structural_similarity}`);
  assert.ok(cmp.raw_token_similarity < 0.35, `Expected low raw similarity, got ${cmp.raw_token_similarity}`);
  assert.equal(cmp.renamed_clone_signal, true, 'Must flag renamed clone smoking gun');

  const setRes = compareFileSets([{ path: 'src/a.ts', content: original }], [{ path: 'core/b.ts', content: renamedClone }]);
  assert.equal(setRes.suspected_renamed_clone_count, 1);
});

test('universal chat export parser handles WeChat, Slack, Discord & Telegram', () => {
  const wechatSample = `
Alice
2026年12月15日 13:18
刚看到一个项目 https://github.com/Spearmintai/wind.ai

Bob
2026年12月15日 13:19
这玩意确实有点东西
`;
  assert.equal(detectChatFormat(wechatSample), 'wechat_txt');
  const wxParsed = parseChatExport(wechatSample, { filename: 'group.txt' });
  assert.equal(wxParsed.message_count, 2);
  assert.equal(wxParsed.participants.length, 2);
  assert.equal(wxParsed.extracted_urls[0], 'https://github.com/Spearmintai/wind.ai');
  assert.equal(wxParsed.signals.length, 1);

  const discordSample = JSON.stringify({
    channel: { name: 'ai-alpha' },
    messages: [{ id: '1', author: { name: 'dev1' }, content: 'Check GPT-Ada', timestamp: '2026-12-21T14:00:00Z' }],
  });
  assert.equal(detectChatFormat(discordSample), 'discord_json');
  assert.equal(parseChatExport(discordSample).message_count, 1);
});

test('Wind Studio local web app renders valid JS & responds on / and /api/studio/status', async () => {
  const html = renderStudioHtml();
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Studio HTML must include client script');
  new Function(scriptMatch[1]); // throws SyntaxError if invalid

  const server = createStudioServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const rHtml = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(rHtml.status, 200);
    const rStatus = await fetch(`http://127.0.0.1:${port}/api/studio/status`);
    assert.equal(rStatus.status, 200);
    const st = await rStatus.json();
    assert.equal(st.ok, true);
    assert.equal(st.version, WIND_VERSION);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('compile: Dual Payload (.wind.md + interactive dossier.html with PNG share cards & XSS safety)', () => {
  const sample = {
    slug: 'xss-check',
    title: 'Claim <script>alert(1)</script> vs Reality',
    verdict_badge: 'TEST VERDICT',
    verdict_tone: 'hype',
    tldr_narrative: 'Claims 100x speedup',
    tldr_facts: 'Benchmarks show 1.05x',
    roast_verdict: '100x in slides, 1.05x in `pytest`.',
    palette: [{ aspect: 'Speed', tag: 'OVERCLAIM', narrative: '100x', facts: '1.05x' }],
    timeline: [{ time: '2026-12-19', actor: 'Author', source: 'HN', event: 'Posted benchmark' }],
    receipts: [
      { source: 'github', title: 'Bench repo', url: 'https://github.com/example/bench', quote: '1.05x' },
      { source: 'web', title: 'Malicious link', url: 'javascript:alert(1)', quote: 'blocked' },
    ],
    generated_at: 1797681600000,
    open_unknowns: ['GPU driver version not disclosed'],
    sources_used: ['hn', 'github'],
  };

  const md = compileContextPackMarkdown(sample);
  assert.match(md, /schema: wind\.context-pack\.v1/);
  assert.match(md, /VERIFIED CHRONICLE/);
  assert.match(md, /GPU driver version not disclosed/);

  const html = compileDossierHtml(sample);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /id="png-x-btn"/);
  assert.match(html, /id="png-poster-btn"/);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'Must escape HTML script injection');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('href="javascript:'), 'Must block javascript: URI XSS in receipts');
});

test('packs: save, list, and readPackMarkdown with public showcase fixture', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-packs-'));
  try {
    const example = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'examples', 'junhan-sun-jepa-live-check.json'), 'utf8')
    );
    const saved = saveCompiledPack(example, { outDir: tmpDir });
    assert.ok(fs.existsSync(saved.mdPath));
    assert.ok(fs.existsSync(saved.htmlPath));
    assert.ok(fs.existsSync(saved.jsonPath));

    const packs = listPacks({ outDir: tmpDir });
    assert.equal(packs.length, 1);
    assert.equal(packs[0].slug, example.slug);

    const read = readPackMarkdown(example.slug, { outDir: tmpDir });
    assert.match(read.content, /WIND CONTEXT PACK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('local passive feed: append and query via isolated WIND_HOME', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-home-'));
  const prevHome = process.env.WIND_HOME;
  process.env.WIND_HOME = tmpHome;
  try {
    appendPassiveFeed({
      source: 'x_tab',
      title: 'JEPA collapse thread on X',
      url: 'https://x.com/example/status/123',
      text: 'Someone pointed out equation 4 is equivalent to VICReg.',
    });
    const hits = readPassiveFeed({ query: 'VICReg', limit: 5 });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].source, 'x_tab');
    assert.match(hits[0].snippet, /VICReg/);
  } finally {
    if (prevHome === undefined) delete process.env.WIND_HOME;
    else process.env.WIND_HOME = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('gateway HTTP server: hardened CORS, SSRF guard, no local leak, authenticated ingest', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-gw-'));
  const prevHome = process.env.WIND_HOME;
  process.env.WIND_HOME = tmpHome;
  const server = createGatewayServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const hRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(hRes.status, 200);
    assert.equal(hRes.headers.get('access-control-allow-origin'), null);
    const hJson = await hRes.json();
    assert.equal(hJson.ok, true);
    assert.ok(!hJson.sources.includes('local'));

    const unauthRes = await fetch(`http://127.0.0.1:${port}/api/ingest/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.example', text: 'poison' }),
    });
    assert.equal(unauthRes.status, 401);

    const token = getOrCreateBridgeToken();
    const postRes = await fetch(`http://127.0.0.1:${port}/api/ingest/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wind-Token': token },
      body: JSON.stringify({
        source: 'xhs_tab',
        title: 'Xiaohongshu note test',
        url: 'https://www.xiaohongshu.com/explore/abc',
        text: 'Top comment debunked the viral claim.',
      }),
    });
    assert.equal(postRes.status, 200);

    const leakRes = await fetch(`http://127.0.0.1:${port}/api/sweep?q=debunked&sources=local`);
    assert.equal(leakRes.status, 400);

    const ssrfRes = await fetch(`http://127.0.0.1:${port}/api/sweep?q=${encodeURIComponent(`http://127.0.0.1:${port}/health`)}&sources=web`);
    assert.equal(ssrfRes.status, 400);

    const provRes = await fetch(`http://127.0.0.1:${port}/api/providers`);
    assert.equal(provRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevHome === undefined) delete process.env.WIND_HOME;
    else process.env.WIND_HOME = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('gateway LRU cache & per-IP rate limiting', async () => {
  const lru = new LruCache({ maxEntries: 2, ttlMs: 10_000 });
  lru.set('a', 1); lru.set('b', 2);
  assert.equal(lru.get('a'), 1);
  lru.set('c', 3);
  assert.equal(lru.get('b'), null);

  const rl = new RateLimiter({ maxRequests: 2, windowMs: 60_000 });
  assert.equal(rl.check('1.2.3.4').allowed, true);
  assert.equal(rl.check('1.2.3.4').allowed, true);
  assert.equal(rl.check('1.2.3.4').allowed, false);

  let calls = 0;
  const server = createGatewayServer({
    rateLimitPerMin: 2,
    cacheTtlMs: 60_000,
    sweepImpl: async (q) => {
      calls += 1;
      return { schema: 'wind.sweep.v2', query: q, items: [] };
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const r1 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r1.headers.get('x-wind-cache'), 'miss');
    const r2 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r2.headers.get('x-wind-cache'), 'hit');
    assert.equal(calls, 1);
    const r3 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r3.status, 429);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('validateDossier: Chronicle requirement, evidence-lock and anti-slop enforcement', () => {
  const sloppy = {
    slug: 'slop-test',
    title: 'Sloppy Dossier',
    tldr_narrative: 'Big claim',
    tldr_facts: 'Some reality',
    roast_verdict: '总的来说，这件事未来可期，it remains to be seen.',
    palette: [{ aspect: 'A', narrative: 'X', facts: 'Y' }],
    receipts: [],
    open_unknowns: [],
  };
  const strictRes = validateDossier(sloppy, { strict: true });
  assert.equal(strictRes.ok, false);
  assert.ok(strictRes.errors.some((e) => e.includes('Evidence-lock')));
  assert.ok(strictRes.errors.some((e) => e.includes('banned RLHF slop')));

  const clean = {
    ...sloppy,
    roast_verdict: '宣称自研引擎，git log 里还留着上游作者的 TODO。',
    timeline: [{ time: '2026-12-20', actor: 'Repo', source: 'GitHub', event: 'Initial commit' }],
    receipts: [{ source: 'github', title: 'Commit', url: 'https://github.com/a/b', quote: 'TODO' }],
    open_unknowns: ['Private branch not audited'],
  };
  assert.equal(validateDossier(clean, { strict: true }).ok, true);
  assert.equal(validateDossier({ ...clean, timeline: [] }, { strict: true }).ok, false);
});

test('web provider parsers: Bing RSS/HTML, Baidu HTML, Chinese pubDate, relevance, direct HTML extract', () => {
  assert.equal(parseBingPubDate('周五, 18 12月 2026 09:06:00 GMT'), '2026-12-18T09:06:00.000Z');
  const rssItems = parseBingRss(`<rss><channel><item><title>DeepSeek-R1 - 知乎</title><link>https://www.zhihu.com/question/12345</link><description>知乎热议 DeepSeek-R1</description><pubDate>周五, 18 12月 2026 11:29:00 GMT</pubDate></item></channel></rss>`, 5);
  assert.equal(rssItems[0].source, 'zhihu');
  assert.ok(scoreQueryRelevance(rssItems[0], 'DeepSeek R1') >= 0.5);

  const bhItems = parseBingHtml(`<li class="b_algo"><h2><a href="https://example.com/news">Demo Title</a></h2><p>Snippet text阅读更多</p></li>`, 5);
  assert.equal(bhItems[0].snippet, 'Snippet text');

  const bdItems = parseBaiduHtml(`<div class="result c-container" mu="https://www.zhihu.com/question/123"><h3><a href="http://www.baidu.com/link?url=x">DeepSeek R1 - 知乎</a></h3><span>论文原话排除前期研发</span></div>`, 5);
  assert.equal(bdItems[0].source, 'zhihu');

  const extracted = extractReadableFromHtml('<html><head><title>Article Title</title></head><body><script>bad()</script><article>' + 'Real content '.repeat(40) + '</article></body></html>', 'https://example.com');
  assert.ok(!extracted.text.includes('bad()'));
});

test('MCP JSON-RPC handler (17 tools) & live stdio handshake', async () => {
  const initRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(initRes.result.serverInfo.version, WIND_VERSION);

  const listRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 17);
  assert.equal(MCP_TOOLS.length, 17);
  for (const required of ['wind_research', 'wind_timeline', 'wind_hot', 'wind_feed', 'wind_sweep', 'wind_thread', 'wind_read', 'wind_palette', 'wind_diff', 'wind_ledger', 'wind_whois', 'wind_rep', 'wind_level', 'wind_watch_once', 'wind_catchup', 'wind_compile']) {
    assert.ok(listRes.result.tools.some((t) => t.name === required), `Missing MCP tool ${required}`);
  }
  const researchTool = listRes.result.tools.find((t) => t.name === 'wind_research');
  assert.ok(/DEFAULT FIRST CALL/i.test(researchTool.description));
  assert.equal(listRes.result.tools[0].name, 'wind_research');
  assert.equal(listRes.result.tools[1].name, 'wind_timeline');
  const timelineTool = listRes.result.tools.find((t) => t.name === 'wind_timeline');
  assert.ok(/time-truncated/i.test(timelineTool.description));
  assert.ok(/scene/i.test(timelineTool.description));

  const child = spawn(process.execPath, [CLI, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const stdoutPromise = new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('MCP stdio timeout')); }, 4000);
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (buf.includes('\n')) { clearTimeout(timer); child.kill(); resolve(buf.trim()); }
    });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }) + '\n');
  const parsed = JSON.parse(await stdoutPromise);
  assert.equal(parsed.id, 9);
  assert.equal(parsed.result.tools.length, 17);
  const levelTool = listRes.result.tools.find((t) => t.name === 'wind_level');
  assert.ok(/这玩意到底啥水平/.test(levelTool.description));
  assert.ok(/insider/i.test(levelTool.description));
  assert.deepEqual(levelTool.inputSchema.required, ['query']);
});

test('WeChat Official Account parser, RSS parser & offline catch-up engine', () => {
  assert.equal(isWechatMpUrl('https://mp.weixin.qq.com/s/xqL3u4Fc2psFwOTu4HVVbQ'), true);
  assert.equal(isWechatMpUrl('https://example.com/a'), false);

  const sampleHtml = `<html><head>
    <meta property="og:title" content="一级市场何以至此" />
    <meta property="og:description" content="到底是世界变了还是我变了。" />
    <meta property="og:image" content="https://mmbiz.qpic.cn/cover.jpg" />
    <meta property="article:author" content="elsewhere" />
  </head><body>
    <h1 id="activity-name"><span class="js_title_inner">一级市场何以至此</span></h1>
    <a id="js_name">elsewhere别处发生</a>
    <script>var ct = "1797573751";</script>
    <div id="js_content"><p>第一段正文，谈论一级市场的思潮演变。</p><p>第二段正文，包含具体数据与案例。</p></div>
    <div class="rich_media_tool">end</div>
  </body></html>`;
  const parsed = parseWechatMpHtml(sampleHtml, 'https://mp.weixin.qq.com/s/test');
  assert.equal(parsed.title, '一级市场何以至此');
  assert.equal(parsed.account, 'elsewhere别处发生');
  assert.equal(parsed.published_at, '2026-12-18T06:02:31.000Z');
  assert.ok(parsed.content_text.includes('第一段正文'));
  assert.ok(!parsed.content_text.includes('rich_media_tool'));

  const rssXml = `<rss><channel>
    <item>
      <title><![CDATA[卡兹克：GPT-Ada 深度解析]]></title>
      <link>https://mp.weixin.qq.com/s/abc123</link>
      <description><![CDATA[<p>正文摘要内容</p>]]></description>
      <pubDate>Mon, 22 Dec 2026 08:00:00 GMT</pubDate>
      <dc:creator>卡兹克</dc:creator>
    </item>
  </channel></rss>`;
  const rssItems = parseRssXml(rssXml, { feedName: 'WeWe-RSS', limit: 5 });
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].title, '卡兹克：GPT-Ada 深度解析');
  assert.equal(rssItems[0].author, '卡兹克');
  assert.equal(rssItems[0].snippet, '正文摘要正文摘要'.slice(0, 0) + '正文摘要内容');

  // Catch-up windows & markdown
  const wins = buildCatchupWindows(90, Date.parse('2026-12-23T00:00:00Z'));
  assert.equal(wins.length, 3);
  assert.ok(wins[0].start_ms < wins[2].end_ms);
  assert.ok(wins[0].start_ms < wins[1].start_ms && wins[1].start_ms < wins[2].start_ms);
  const md = compileCatchupMarkdown({
    topic: 'AI agents',
    days: 90,
    since: '90d',
    generated_at: '2026-12-23T00:00:00Z',
    window_count: 3,
    total_signals: 12,
    sentiment_pulse: { dominant_label_zh: '高度质疑与拆台主导', dominant_label_en: 'Skepticism', controversy_index: 62, polarization: 0.3, summary_zh: '测试风向' },
    key_entities: [{ token: 'openai', count: 4 }],
    resonant_clusters: [{ cluster_key: 'gpt-ada', sources: ['hn', 'github'], titles: ['a', 'b'] }],
    windows: [{ window: '2026-10-01 → 2026-11-01', start: '2026-10-01', end: '2026-11-01', count: 2, milestones: [{ source: 'hn', kind: 'story', title: 'GPT-Ada launch', url: 'https://a.com', published_at: '2026-10-15T00:00:00Z' }] }],
    top_milestones: [{ source: 'hn', kind: 'story', title: 'GPT-Ada launch', url: 'https://a.com', published_at: '2026-10-15T00:00:00Z', snippet: 'Big launch' }],
  });
  assert.match(md, /schema: wind\.catchup-pack\.v1/);
  assert.match(md, /CHRONOLOGICAL CHRONICLE/);
  assert.match(md, /GPT-Ada launch/);
});

test('reputation (风评) engine: evidence-locked score, verdict, platform breakdown & quotes', async () => {
  const negativeItems = [
    { source: 'hn', kind: 'comment', title: 'HN Comment on: TestPerson', author: 'a', url: 'https://news.ycombinator.com/item?id=1', snippet: 'This is overhyped vaporware, does not reproduce, pure marketing.', signal_role: 'comment_pushback' },
    { source: 'hn', kind: 'comment', title: 'HN Comment on: TestPerson', author: 'b', url: 'https://news.ycombinator.com/item?id=2', snippet: 'Complete scam, misleading and deceptive, no evidence at all.', signal_role: 'comment_pushback' },
    { source: 'wechat_mp', kind: 'article', title: '深度质疑：翻车现场', author: '公众号', url: 'https://mp.weixin.qq.com/s/abc', snippet: '这篇文章质疑其数据造假，称其套壳、吹牛，复现不了。', signal_role: 'web_context' },
    { source: 'web', kind: 'article', title: 'Criticism mounts', author: 'site', url: 'https://example.com/1', snippet: 'Critics call the demo misleading hype with no proof.' },
  ];
  const positiveItems = [
    { source: 'x', kind: 'tweet', title: 'tweet', author: 'c', url: 'https://x.com/c/status/1', snippet: 'This is a genuine breakthrough, incredible and impressive work!' },
    { source: 'web', kind: 'article', title: 'Impressive', author: 'site2', url: 'https://example.com/2', snippet: 'An amazing game-changer, legit and transformative.' },
  ];
  const allItems = [...negativeItems, ...positiveItems];
  const adapters = {
    hn: async () => allItems.filter((i) => i.source === 'hn'),
    web_zh: async () => allItems.filter((i) => i.source === 'web'),
    web_en: async () => [],
    wechat: async () => allItems.filter((i) => i.source === 'wechat_mp'),
    reddit: async () => { throw new Error('blocked'); },
    x: async () => allItems.filter((i) => i.source === 'x'),
    xhs: async () => [],
  };

  const rep = await runReputation('@TestPerson', { adapters });
  assert.equal(rep.schema, 'wind.reputation.v1');
  assert.equal(rep.target, 'TestPerson');
  assert.equal(rep.total_signals, 6);
  assert.ok(rep.reputation_score < 45, `expected negative score, got ${rep.reputation_score}`);
  assert.equal(rep.verdict, 'negative');
  assert.match(rep.verdict_badge, /风评受损/);
  assert.equal(rep.platform_breakdown[0].source, 'hn');
  assert.equal(rep.platform_breakdown[0].count, 2);
  assert.ok(rep.representative_quotes.length > 0);
  assert.ok(rep.representative_quotes.every((q) => q.url && q.stance && q.quote));
  assert.ok(rep.representative_quotes.some((q) => q.stance === 'negative'));
  assert.ok(rep.receipts.length >= 5);
  assert.equal(rep.sources_failed[0].source, 'reddit');
  assert.ok(rep.caveats.some((c) => c.includes('事实定性')));
  assert.match(rep.summary_zh, /TestPerson/);
  assert.match(rep.summary_en, /reputation score/);
  assert.equal(rep.evidence_strength, 'medium');

  // Dedupe by URL
  const dup = summarizeReputation([negativeItems[0], negativeItems[0], negativeItems[1]], { target: 'x' });
  assert.equal(dup.total_signals, 2);

  // Too few signals → insufficient
  const few = summarizeReputation([negativeItems[0]], { target: 'x' });
  assert.equal(few.verdict, 'insufficient');

  // Empty → insufficient + unconfigured caveat
  const empty = summarizeReputation([], { target: 'nobody', sources_unconfigured: ['x', 'xhs'] });
  assert.equal(empty.total_signals, 0);
  assert.equal(empty.verdict, 'insufficient');
  assert.ok(empty.caveats.some((c) => c.includes('未配置 X')));

  // Polarized: equally strong praise and pushback (comments weighted 1.5x)
  const polarizedItems = [
    { source: 'hn', kind: 'comment', title: 'c1', author: 'a', url: 'https://a/1', snippet: 'overhyped vaporware, misleading, no evidence, does not reproduce' },
    { source: 'hn', kind: 'comment', title: 'c2', author: 'b', url: 'https://a/2', snippet: 'scam and deceptive, pure marketing hype' },
    { source: 'hn', kind: 'comment', title: 'c3', author: 'c', url: 'https://a/3', snippet: 'genuine breakthrough, incredible, amazing, impressive, legit' },
    { source: 'hn', kind: 'comment', title: 'c4', author: 'd', url: 'https://a/4', snippet: 'a game-changer, transformative, incredible, love this' },
  ];
  const pol = summarizeReputation(polarizedItems, { target: 'Split' });
  assert.equal(pol.dominant_mood, 'polarized');
  assert.equal(pol.verdict, 'polarized');
  assert.match(pol.verdict_badge, /两极分化/);

  // Strongly positive
  const positiveOnly = [
    ...positiveItems,
    { source: 'web', kind: 'article', title: 'Great', author: 's3', url: 'https://example.com/3', snippet: 'A legit breakthrough and amazing work, truly impressive.' },
    { source: 'hn', kind: 'story', title: 'Show HN: great', author: 's4', url: 'https://example.com/4', snippet: 'Impressive game-changer that is legit and transformative.' },
    { source: 'web', kind: 'article', title: 'Mild concern', author: 's5', url: 'https://example.com/5', snippet: 'Some say it is overhyped, but mostly noise.' },
  ];
  const pos = summarizeReputation(positiveOnly, { target: 'Good' });
  assert.equal(pos.verdict, 'positive');
  assert.ok(pos.reputation_score >= 65, `expected positive score, got ${pos.reputation_score}`);
  assert.match(pos.verdict_badge, /口碑良好/);

  // One stray critical mention among neutral coverage must NOT brand someone "风评受损"
  const noisyNeutral = [
    { source: 'web', kind: 'article', title: 'Company reports earnings', author: 's', url: 'https://n/1', snippet: 'Quarterly revenue and delivery numbers were published today.' },
    { source: 'web', kind: 'article', title: 'New factory opens', author: 's', url: 'https://n/2', snippet: 'The plant began production this week according to the filing.' },
    { source: 'web', kind: 'article', title: 'Product launch event', author: 's', url: 'https://n/3', snippet: 'Executives presented the roadmap on stage.' },
    { source: 'web', kind: 'article', title: 'Analyst note', author: 's', url: 'https://n/4', snippet: 'Shipments rose year over year, analysts wrote.' },
    { source: 'web', kind: 'article', title: 'Supplier update', author: 's', url: 'https://n/5', snippet: 'A supplier confirmed the order volume.' },
    { source: 'web', kind: 'article', title: 'Interview', author: 's', url: 'https://n/6', snippet: 'The founder discussed manufacturing plans.' },
    { source: 'web', kind: 'article', title: 'Review roundup', author: 's', url: 'https://n/7', snippet: 'Reviewers called the software disappointing and overrated.' },
  ];
  const noisy = summarizeReputation(noisyNeutral, { target: 'NeutralCo' });
  assert.equal(noisy.verdict, 'neutral');
  assert.ok(noisy.reputation_score < 50, 'one negative hit lowers the score slightly');
  assert.match(noisy.verdict_badge, /暂无强烈风评/);
});

test('AccountStore: key hashing, persistence reload & redeem code parsing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-acc-'));
  try {
    const file = path.join(tmp, 'accounts.json');
    const store = new AccountStore({ filePath: file, freeCredits: 10, costs: { sweep: 1 } });
    assert.equal(parseRedeemCodes('A:5, B:10 ,bad, C:0, D:-2').size, 2);
    assert.equal(parseRedeemCodes('A:5').get('A'), 5);

    assert.throws(() => store.signup({ email: 'nope' }), /valid email/);
    const { user, api_key } = store.signup({ email: 'a@b.co' });
    assert.equal(user.credits, 10);
    assert.ok(api_key.startsWith('wind_live_'));
    assert.throws(() => store.signup({ email: 'A@B.co' }), /already exists/);
    assert.equal(store.authenticate(api_key).id, user.id);
    assert.equal(store.authenticate('wind_live_wrong'), null);
    assert.equal(store.authenticate(''), null);

    const ch = store.charge(user.id, { endpoint: 'sweep', query: 'q', credits: 3 });
    assert.equal(ch.ok, true);
    assert.equal(ch.remaining, 7);
    assert.equal(ch.charged, 3);
    const poor = store.charge(user.id, { endpoint: 'sweep', credits: 99 });
    assert.equal(poor.ok, false);
    assert.equal(poor.reason, 'insufficient_credits');
    assert.equal(poor.remaining, 7);

    // Reload from disk → key still authenticates, balance persisted
    const store2 = new AccountStore({ filePath: file, freeCredits: 10 });
    assert.equal(store2.authenticate(api_key).credits, 7);

    const t1 = store2.addCredits(user.id, 5, { external_id: 'evt_1' });
    const t2 = store2.addCredits(user.id, 5, { external_id: 'evt_1' });
    assert.equal(t1.credits_added, 5);
    assert.equal(t2.idempotent, true);
    assert.equal(t2.credits_added, 0);
    assert.equal(store2.getUser(user.id).credits, 12);
    assert.equal(store2.addCredits(user.id, -5, {}).ok, false);
    assert.equal(store2.addCredits(user.id, 0, {}).ok, false);
    assert.equal(store2.addCredits('usr_missing', 5, {}).ok, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('gateway hosted accounts & credits: signup, 402 top-up wall, free cache hits, redeem & signed webhook', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-cloud-'));
  const prevHome = process.env.WIND_HOME;
  const prevCodes = process.env.WIND_REDEEM_CODES;
  process.env.WIND_HOME = tmpHome;
  process.env.WIND_REDEEM_CODES = 'LAUNCH-50:50';
  let sweepCalls = 0;
  const server = createGatewayServer({
    accountsPath: path.join(tmpHome, 'accounts.json'),
    requireAccount: true,
    freeCredits: 3,
    costs: { sweep: 1, whois: 2, rep: 2 },
    topupUrl: 'https://wind.ai/#cloud',
    paymentWebhookSecret: 'whsec_test',
    rateLimitPerMin: 100,
    signupPerHour: 100,
    sweepImpl: async (q) => {
      sweepCalls += 1;
      return { schema: 'wind.sweep.v2', query: q, items: [] };
    },
    whoisImpl: async (t) => ({ schema: 'wind.whois.v1', target: t, reputation: { reputation_score: 10 } }),
    repImpl: async (t) => ({ schema: 'wind.reputation.v1', target: t, reputation_score: 10 }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Pricing is public
    const pricing = await (await fetch(`${base}/api/pricing`)).json();
    assert.equal(pricing.free_credits, 3);
    assert.equal(pricing.costs.sweep, 1);
    assert.equal(pricing.cache_hits, 'free');
    assert.equal(pricing.topup_url, 'https://wind.ai/#cloud');

    // Anonymous access is blocked when requireAccount is on
    const anon = await fetch(`${base}/api/sweep?q=hello&sources=hn`);
    assert.equal(anon.status, 401);

    // Signup validation
    const bad = await fetch(`${base}/api/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(bad.status, 400);

    const signupRes = await fetch(`${base}/api/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'Founder@Example.com', name: 'Founder' }),
    });
    assert.equal(signupRes.status, 201);
    const signup = await signupRes.json();
    assert.ok(signup.api_key.startsWith('wind_live_'));
    assert.equal(signup.user.credits, 3);
    assert.equal(signup.user.email, 'founder@example.com');
    const key = signup.api_key;
    const authHeaders = { Authorization: `Bearer ${key}` };

    // Duplicate email → 409
    const dup = await fetch(`${base}/api/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'founder@example.com' }),
    });
    assert.equal(dup.status, 409);

    // Raw key is never persisted
    const persisted = fs.readFileSync(path.join(tmpHome, 'accounts.json'), 'utf8');
    assert.ok(!persisted.includes(key));

    // /api/me
    const me = await (await fetch(`${base}/api/me`, { headers: authHeaders })).json();
    assert.equal(me.user.credits, 3);
    assert.ok(Array.isArray(me.usage));

    // Invalid key → 401
    assert.equal((await fetch(`${base}/api/me`, { headers: { Authorization: 'Bearer wind_live_bogus' } })).status, 401);

    // sweep #1: cache miss, costs 1
    const s1 = await fetch(`${base}/api/sweep?q=hello&sources=hn`, { headers: authHeaders });
    assert.equal(s1.status, 200);
    assert.equal(s1.headers.get('x-wind-cache'), 'miss');
    assert.equal(s1.headers.get('x-wind-credits-charged'), '1');
    assert.equal(s1.headers.get('x-wind-credits-remaining'), '2');

    // sweep #2 same query: cache hit is free
    const s2 = await fetch(`${base}/api/sweep?q=hello&sources=hn`, { headers: authHeaders });
    assert.equal(s2.status, 200);
    assert.equal(s2.headers.get('x-wind-cache'), 'hit');
    assert.equal(s2.headers.get('x-wind-credits-charged'), '0');
    assert.equal(s2.headers.get('x-wind-credits-remaining'), '2');
    assert.equal(sweepCalls, 1);

    // rep costs 2 → remaining 0
    const r1 = await fetch(`${base}/api/rep?target=TestPerson`, { headers: authHeaders });
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-wind-credits-remaining'), '0');

    // Next paid call → 402 top-up wall, impl NOT executed
    const s3 = await fetch(`${base}/api/sweep?q=newquery&sources=hn`, { headers: authHeaders });
    assert.equal(s3.status, 402);
    const s3j = await s3.json();
    assert.equal(s3j.code, 'insufficient_credits');
    assert.equal(s3j.credits_remaining, 0);
    assert.equal(s3j.required_credits, 1);
    assert.equal(s3j.topup_url, 'https://wind.ai/#cloud');
    assert.equal(s3.headers.get('x-wind-credits-remaining'), '0');
    assert.equal(sweepCalls, 1);

    // Cached result stays free even at 0 credits
    const s4 = await fetch(`${base}/api/sweep?q=hello&sources=hn`, { headers: authHeaders });
    assert.equal(s4.status, 200);
    assert.equal(s4.headers.get('x-wind-cache'), 'hit');

    // whois also gated (cost 2 > 0)
    const w402 = await fetch(`${base}/api/whois?target=someone`, { headers: authHeaders });
    assert.equal(w402.status, 402);

    // Redeem a code
    const redeem = await fetch(`${base}/api/redeem`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'LAUNCH-50' }),
    });
    assert.equal(redeem.status, 200);
    const redeemJson = await redeem.json();
    assert.equal(redeemJson.credits_added, 50);
    assert.equal(redeemJson.credits_remaining, 50);
    const redeem2 = await fetch(`${base}/api/redeem`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'LAUNCH-50' }),
    });
    assert.equal(redeem2.status, 409);
    const redeem3 = await fetch(`${base}/api/redeem`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NOPE' }),
    });
    assert.equal(redeem3.status, 404);

    // whois now works and charges 2
    const w1 = await fetch(`${base}/api/whois?target=someone`, { headers: authHeaders });
    assert.equal(w1.status, 200);
    assert.equal(w1.headers.get('x-wind-credits-charged'), '2');
    assert.equal(w1.headers.get('x-wind-credits-remaining'), '48');

    // Top-up webhook: unsigned rejected, signed accepted, replay idempotent
    const topupBody = JSON.stringify({ email: 'founder@example.com', credits: 500, amount_cents: 999, provider: 'stripe', external_id: 'evt_123' });
    const unsigned = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: topupBody,
    });
    assert.equal(unsigned.status, 401);
    const sig = crypto.createHmac('sha256', 'whsec_test').update(topupBody).digest('hex');
    const signed = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wind-Signature': sig },
      body: topupBody,
    });
    assert.equal(signed.status, 200);
    const signedJson = await signed.json();
    assert.equal(signedJson.credits_added, 500);
    assert.equal(signedJson.credits_remaining, 548);
    const replay = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wind-Signature': sig },
      body: topupBody,
    });
    const replayJson = await replay.json();
    assert.equal(replayJson.idempotent, true);
    assert.equal(replayJson.credits_added, 0);

    // Usage ledger recorded charges + topup
    const me2 = await (await fetch(`${base}/api/me`, { headers: authHeaders })).json();
    assert.equal(me2.user.credits, 548);
    assert.ok(me2.usage.some((u) => u.type === 'topup' && u.credits === 500));
    assert.ok(me2.usage.some((u) => u.type === 'charge' && u.endpoint === 'rep' && u.credits === -2));
    assert.ok(me2.usage.some((u) => u.type === 'charge' && u.endpoint === 'sweep' && u.credits === -1));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevHome === undefined) delete process.env.WIND_HOME;
    else process.env.WIND_HOME = prevHome;
    if (prevCodes === undefined) delete process.env.WIND_REDEEM_CODES;
    else process.env.WIND_REDEEM_CODES = prevCodes;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('payments: credit packs, Stripe signature verification & checkout.session.completed extraction', async () => {
  // parseCreditPacks
  assert.deepEqual(parseCreditPacks(null).map((p) => p.id), DEFAULT_CREDIT_PACKS.map((p) => p.id));
  assert.equal(parseCreditPacks('not json').length, DEFAULT_CREDIT_PACKS.length);
  const custom = parseCreditPacks('[{"id":"mini","credits":100,"amount_cents":100,"label":"Mini"},{"id":"mini","credits":9,"amount_cents":9},{"id":"bad","credits":0,"amount_cents":5},{"id":"free","credits":5,"amount_cents":0,"currency":"CNY"}]');
  assert.equal(custom.length, 2);
  assert.equal(custom[0].credits, 100);
  assert.equal(custom[0].currency, 'usd');
  assert.equal(custom[1].currency, 'cny');

  // verifyStripeSignature: valid, wrong secret, tampered body, expired timestamp, multiple v1, malformed
  const secret = 'whsec_test_secret';
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
  const now = 1_800_000_000;
  const header = signStripeWebhook(body, secret, now);
  assert.equal(verifyStripeSignature(body, header, secret, { nowSec: now }), true);
  assert.equal(verifyStripeSignature(body + ' ', header, secret, { nowSec: now }), false);
  assert.equal(verifyStripeSignature(body, header, 'whsec_other', { nowSec: now }), false);
  assert.equal(verifyStripeSignature(body, header, secret, { nowSec: now + 301 }), false);
  assert.equal(verifyStripeSignature(body, header, secret, { nowSec: now + 299 }), true);
  assert.equal(verifyStripeSignature(body, `t=${now},v1=deadbeef,${header.split(',')[1]}`, secret, { nowSec: now }), true);
  assert.equal(verifyStripeSignature(body, '', secret, { nowSec: now }), false);
  assert.equal(verifyStripeSignature(body, 'garbage', secret, { nowSec: now }), false);
  assert.equal(verifyStripeSignature(body, header, '', { nowSec: now }), false);

  // extractStripeTopup
  const evt = {
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: { object: { payment_status: 'paid', amount_total: 900, currency: 'usd', metadata: { user_id: 'usr_1', credits: '1000', pack_id: 'starter' } } },
  };
  assert.deepEqual(extractStripeTopup(evt), { user_id: 'usr_1', credits: 1000, amount_cents: 900, currency: 'usd', provider: 'stripe', external_id: 'evt_1' });
  // client_reference_id fallback
  const evt2 = { id: 'evt_2', type: 'checkout.session.completed', data: { object: { client_reference_id: 'usr_2', metadata: { credits: '6000' }, payment_status: 'no_payment_required' } } };
  assert.equal(extractStripeTopup(evt2).user_id, 'usr_2');
  assert.equal(extractStripeTopup(evt2).credits, 6000);
  // ignored: wrong event type, unpaid, missing user, bad credits, null
  assert.equal(extractStripeTopup({ ...evt, type: 'checkout.session.expired' }), null);
  assert.equal(extractStripeTopup({ ...evt, data: { object: { ...evt.data.object, payment_status: 'unpaid' } } }), null);
  assert.equal(extractStripeTopup({ ...evt, data: { object: { ...evt.data.object, metadata: { credits: '1000' } } } }), null);
  assert.equal(extractStripeTopup({ ...evt, data: { object: { ...evt.data.object, metadata: { user_id: 'usr_1', credits: '0' } } } }), null);
  assert.equal(extractStripeTopup(null), null);

  // createStripeCheckoutSession builds the right form-encoded request
  let captured = null;
  const session = await createStripeCheckoutSession({
    secretKey: 'sk_test_123',
    pack: DEFAULT_CREDIT_PACKS[0],
    user: { id: 'usr_1', email: 'buyer@example.com' },
    successUrl: 'https://wind.ai/?paid=1',
    cancelUrl: 'https://wind.ai/#cloud',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200, json: async () => ({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }) };
    },
  });
  assert.equal(session.id, 'cs_test_1');
  assert.equal(session.url, 'https://checkout.stripe.com/c/pay/cs_test_1');
  assert.equal(captured.url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk_test_123');
  const form = new URLSearchParams(captured.init.body);
  assert.equal(form.get('mode'), 'payment');
  assert.equal(form.get('customer_email'), 'buyer@example.com');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '900');
  assert.equal(form.get('metadata[user_id]'), 'usr_1');
  assert.equal(form.get('metadata[credits]'), '1000');
  assert.equal(form.get('metadata[pack_id]'), 'starter');
  await assert.rejects(
    () => createStripeCheckoutSession({ secretKey: 'sk', pack: DEFAULT_CREDIT_PACKS[0], user: { id: 'u' }, successUrl: 's', cancelUrl: 'c', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid API Key' } }) }) }),
    /Stripe checkout failed: Invalid API Key/
  );
});

test('gateway payments: POST /api/checkout + Stripe signed webhook top-up, replay idempotency & bad signatures', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-pay-'));
  const prevHome = process.env.WIND_HOME;
  process.env.WIND_HOME = tmpHome;
  const checkoutCalls = [];
  const server = createGatewayServer({
    accountsPath: path.join(tmpHome, 'accounts.json'),
    requireAccount: true,
    freeCredits: 1,
    costs: { sweep: 1, whois: 2, rep: 2 },
    topupUrl: 'https://wind.ai/#cloud',
    stripeSecretKey: 'sk_test_gateway',
    stripeWebhookSecret: 'whsec_gateway',
    checkoutSuccessUrl: 'https://wind.ai/?paid=1#cloud',
    checkoutCancelUrl: 'https://wind.ai/#cloud',
    rateLimitPerMin: 100,
    signupPerHour: 100,
    checkoutImpl: async (args) => {
      checkoutCalls.push(args);
      return { id: 'cs_live_1', url: `https://checkout.stripe.com/pay/${args.pack.id}`, provider: 'stripe' };
    },
    sweepImpl: async (q) => ({ schema: 'wind.sweep.v2', query: q, items: [] }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const pricing = await (await fetch(`${base}/api/pricing`)).json();
    assert.equal(pricing.checkout_enabled, true);
    assert.equal(pricing.payment_provider_configured, true);
    assert.deepEqual(pricing.packs.map((p) => p.id), ['starter', 'pro', 'max']);
    const health = await (await fetch(`${base}/health`)).json();
    assert.equal(health.accounts.checkout_enabled, true);

    const signup = await (await fetch(`${base}/api/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'payer@example.com' }),
    })).json();
    const key = signup.api_key;
    const userId = signup.user.id;
    const authHeaders = { Authorization: `Bearer ${key}` };

    // Anonymous checkout rejected
    const anonCheckout = await fetch(`${base}/api/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack_id: 'starter' }),
    });
    assert.equal(anonCheckout.status, 401);

    // Unknown pack → 400 with pack list
    const badPack = await fetch(`${base}/api/checkout`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack_id: 'nope' }),
    });
    assert.equal(badPack.status, 400);
    assert.deepEqual((await badPack.json()).packs, ['starter', 'pro', 'max']);

    // Valid checkout
    const checkout = await fetch(`${base}/api/checkout`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack_id: 'pro' }),
    });
    assert.equal(checkout.status, 200);
    const checkoutJson = await checkout.json();
    assert.equal(checkoutJson.checkout_url, 'https://checkout.stripe.com/pay/pro');
    assert.equal(checkoutJson.session_id, 'cs_live_1');
    assert.equal(checkoutJson.pack.credits, 6000);
    assert.equal(checkoutCalls.length, 1);
    assert.equal(checkoutCalls[0].secretKey, 'sk_test_gateway');
    assert.equal(checkoutCalls[0].user.id, userId);
    assert.equal(checkoutCalls[0].successUrl, 'https://wind.ai/?paid=1#cloud');

    // Stripe webhook: bad signature → 401, no credits
    const stripeEvent = JSON.stringify({
      id: 'evt_paid_1',
      type: 'checkout.session.completed',
      data: { object: { payment_status: 'paid', amount_total: 4900, currency: 'usd', metadata: { user_id: userId, credits: '6000', pack_id: 'pro' } } },
    });
    const badSig = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` },
      body: stripeEvent,
    });
    assert.equal(badSig.status, 401);
    assert.equal((await (await fetch(`${base}/api/me`, { headers: authHeaders })).json()).user.credits, 1);

    // Stripe webhook: valid signature → credits added
    const goodSig = signStripeWebhook(stripeEvent, 'whsec_gateway');
    const paid = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': goodSig },
      body: stripeEvent,
    });
    assert.equal(paid.status, 200);
    const paidJson = await paid.json();
    assert.equal(paidJson.ok, true);
    assert.equal(paidJson.credits_added, 6000);
    assert.equal(paidJson.credits_remaining, 6001);
    assert.equal(paidJson.idempotent, false);

    // Replay (Stripe retry) → idempotent, no double credit
    const replay = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': goodSig },
      body: stripeEvent,
    });
    assert.equal(replay.status, 200);
    const replayJson = await replay.json();
    assert.equal(replayJson.idempotent, true);
    assert.equal(replayJson.credits_added, 0);
    assert.equal(replayJson.credits_remaining, 6001);

    // Unrelated Stripe event → 200 ignored
    const otherEvent = JSON.stringify({ id: 'evt_other', type: 'payment_intent.created', data: { object: {} } });
    const other = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(otherEvent, 'whsec_gateway') },
      body: otherEvent,
    });
    assert.equal(other.status, 200);
    assert.equal((await other.json()).ignored, true);

    // Unknown user in signed event → 404
    const ghostEvent = JSON.stringify({
      id: 'evt_ghost',
      type: 'checkout.session.completed',
      data: { object: { payment_status: 'paid', metadata: { user_id: 'usr_ghost', credits: '100' } } },
    });
    const ghost = await fetch(`${base}/api/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(ghostEvent, 'whsec_gateway') },
      body: ghostEvent,
    });
    assert.equal(ghost.status, 404);

    // Credits actually spendable + usage ledger records the topup
    const s1 = await fetch(`${base}/api/sweep?q=afterpay&sources=hn`, { headers: authHeaders });
    assert.equal(s1.status, 200);
    assert.equal(s1.headers.get('x-wind-credits-remaining'), '6000');
    const me = await (await fetch(`${base}/api/me`, { headers: authHeaders })).json();
    assert.equal(me.user.credits, 6000);
    assert.ok(me.usage.some((u) => u.type === 'topup' && u.credits === 6000 && u.note === 'stripe'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevHome === undefined) delete process.env.WIND_HOME;
    else process.env.WIND_HOME = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('wind_research: one-shot orchestrator (sweep + pulse + 风评 + identity + chronology) & routing rule installer', async () => {
  // Entity detection
  assert.equal(looksLikeEntity('karpathy'), true);
  assert.equal(looksLikeEntity('@karpathy'), true);
  assert.equal(looksLikeEntity('hypit-ai/hypit'), true);
  assert.equal(looksLikeEntity('https://github.com/hypit-ai/hypit'), true);
  assert.equal(looksLikeEntity('how did hypit go viral'), false);
  assert.equal(looksLikeEntity(''), false);

  const calls = { sweep: null, rep: null, whois: null, timeline: null };
  const impl = {
    sweep: async (q, opts) => {
      calls.sweep = { q, opts };
      return {
        schema: 'wind.sweep.v2',
        query: q,
        total_items: 3,
        sources: { hn: { status: 'ok', count: 2 }, x: { status: 'unconfigured', count: 0 } },
        signal_breakdown: { primary_or_launch: 1, comment_pushback: 1, user_browsing_memory: 0 },
        sentiment_pulse: { dominant_mood: 'polarized', dominant_label_zh: '舆论剧烈撕裂', controversy_index: 72 },
        deep_threads: [{ title: 't' }],
        deep_pages: [],
        items: [
          { source: 'hn', kind: 'story', title: 'late', url: 'https://hn/2', published_at: '2026-09-20T00:00:00Z', score: 8 },
          { source: 'hn', kind: 'story', title: 'early', url: 'https://hn/1', published_at: '2026-09-15T00:00:00Z', score: 9 },
          { source: 'web', kind: 'page', title: 'undated', url: 'https://web/1' },
        ],
      };
    },
    rep: async (q) => {
      calls.rep = q;
      return { reputation_score: 59, verdict: 'neutral', verdict_badge: '🔵 中性信息为主', evidence_strength: 'high', total_signals: 9, sources_unconfigured: ['x', 'xhs'], representative_quotes: [] };
    },
    whois: async (q) => {
      calls.whois = q;
      return { target: q, github: { profile: { login: q } }, academic: null, hn_mentions: [] };
    },
    timeline: async (q, opts) => {
      calls.timeline = { q, opts };
      return {
        schema: 'wind.timeline.v1',
        query: q,
        since: opts.since,
        days: 30,
        window_count: 2,
        total_signals: 4,
        native: true,
        truncation: { per_window: ['hn', 'github', 'x'] },
        summary_zh: '原生时间序列：30 天切成 2 个时间窗口',
        anchors: { day0: { published_at: '2026-09-15T00:00:00Z', source: 'hn', title: 'early', url: 'https://hn/1' }, peak: { window: 'W1', count: 3, engagement: 99, mood: 'skepticism_critique', mood_label_zh: '高度质疑与拆台主导' }, latest: { published_at: '2026-09-20T00:00:00Z', source: 'hn', title: 'late', url: 'https://hn/2' } },
        inflections: [{ window: 'W2', index: 1, reason: 'mood_shift', detail: '风向从 A 转为 B' }],
        windows: [
          { window: 'W1', start: '2026-09-01T00:00:00.000Z', end: '2026-09-15T00:00:00.000Z', count: 3, engagement: 99, mood: { dominant_mood: 'skepticism_critique', label_zh: '高度质疑与拆台主导', label_en: 'Skepticism', controversy_index: 60 }, scene_summary_zh: 's1', top_voices: [{ author: 'pg', sources: ['hn'], count: 1, engagement: 10 }], top_signals: [{ source: 'hn', kind: 'story', title: 'early', url: 'https://hn/1' }], quotes: [{ quote: 'q1', url: 'https://hn/1', author: 'pg', source: 'hn' }], mood_shift: null },
          { window: 'W2', start: '2026-09-15T00:00:00.000Z', end: '2026-09-30T00:00:00.000Z', count: 1, engagement: 5, mood: { dominant_mood: 'excitement_support', label_zh: '积极看好与赞叹突破', label_en: 'Excitement', controversy_index: 10 }, scene_summary_zh: 's2', top_voices: [], top_signals: [], quotes: [], mood_shift: { changed: true, from: 'skepticism_critique', to: 'excitement_support', controversy_delta: -50 } },
        ],
        undated_count: 0,
      };
    },
  };

  const r = await runResearch('karpathy', { impl });
  assert.equal(r.schema, 'wind.research.v1');
  assert.equal(r.query, 'karpathy');
  assert.equal(calls.sweep.opts.deep, true);
  assert.equal(calls.rep, 'karpathy');
  assert.equal(calls.whois, 'karpathy');
  assert.equal(r.top_signals.length, 3);
  assert.deepEqual(r.source_counts, { hn: 2, web: 1 });
  assert.equal(r.total_signals, 3);
  assert.equal(r.chronology.earliest.title, 'early');
  assert.equal(r.chronology.latest.title, 'late');
  assert.equal(r.chronology.dated_signals, 2);
  assert.equal(r.reputation.verdict, 'neutral');
  assert.ok(r.identity && r.identity.github.profile.login === 'karpathy');
  assert.deepEqual(r.sources_unconfigured.sort(), ['x', 'xhs']);
  assert.ok(r.summary_lines.some((l) => l.includes('风评')));
  assert.ok(r.summary_lines.some((l) => l.includes('舆论剧烈撕裂')));
  // Native timeline is on by default and compacted into the research pack
  assert.equal(calls.timeline.q, 'karpathy');
  assert.equal(calls.timeline.opts.since, '30d');
  assert.equal(r.timeline.schema, 'wind.timeline.v1');
  assert.equal(r.timeline.window_count, 2);
  assert.equal(r.timeline.windows.length, 2);
  assert.equal(r.timeline.windows[0].mood.label_zh, '高度质疑与拆台主导');
  assert.equal(r.timeline.anchors.peak.window, 'W1');
  assert.equal(r.timeline.inflections.length, 1);
  assert.ok(r.summary_lines.some((l) => l.includes('原生时间线')));
  assert.ok(r.next_steps.some((s) => s.includes('wind timeline')));
  assert.ok(r.next_steps.some((s) => s.includes('wind level')));
  assert.equal(r.timeline.windows[0].signals, undefined, 'research embeds the compact timeline, not full window signals');
  assert.ok(r.next_steps.some((s) => /twitterApiIoKey/.test(s)));
  assert.deepEqual(r.errors, []);

  // Multi-word question → no identity probe; rep/whois opt-outs honoured
  const calls2 = { whois: 0 };
  const r2 = await runResearch('how did hypit go viral', {
    impl: {
      sweep: impl.sweep,
      rep: async () => null,
      whois: async () => { calls2.whois += 1; return null; },
    },
  });
  assert.equal(calls2.whois, 0);
  assert.equal(r2.identity, null);
  assert.equal(r2.reputation, null);

  const calls3 = { whois: 0, rep: 0 };
  await runResearch('karpathy', {
    impl: {
      sweep: impl.sweep,
      rep: async () => { calls3.rep += 1; return null; },
      whois: async () => { calls3.whois += 1; return null; },
    },
    reputation: false,
    whois: false,
  });
  assert.equal(calls3.rep, 0);
  assert.equal(calls3.whois, 0);

  // Opt-out: timeline: false → timeline block is null and the timeline impl is never called
  const calls4 = { timeline: 0 };
  const r3b = await runResearch('karpathy', {
    impl: { ...impl, timeline: async () => { calls4.timeline += 1; return null; } },
    timeline: false,
  });
  assert.equal(calls4.timeline, 0);
  assert.equal(r3b.timeline, null);

  // Failures are isolated, not thrown
  const r4 = await runResearch('x', {
    impl: {
      sweep: async () => { throw new Error('boom'); },
      rep: async () => { throw new Error('rep boom'); },
      whois: async () => { throw new Error('whois boom'); },
    },
  });
  assert.equal(r4.total_signals, 0);
  assert.equal(r4.errors.length, 3);
  assert.ok(r4.errors[0].includes('sweep: boom'));
  await assert.rejects(() => runResearch('   ', { impl }), /non-empty/);

  // Routing rule installer: create → idempotent → update in place → preserve user content
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-init-'));
  try {
    const file = path.join(tmp, 'AGENTS.md');
    const first = installRoutingRule(file);
    assert.equal(first.changed, true);
    const content1 = fs.readFileSync(file, 'utf8');
    assert.ok(content1.includes(ROUTING_START) && content1.includes(ROUTING_END));
    assert.ok(content1.includes('wind research'));
    assert.ok(content1.includes('wind_research'));
    const second = installRoutingRule(file);
    assert.equal(second.changed, false);
    assert.equal(fs.readFileSync(file, 'utf8'), content1);

    // Existing user content is preserved; block replaced in place, no duplicates
    fs.writeFileSync(file, '# My rules\n\nDo not delete me.\n\n' + ROUTING_START + '\nold block\n' + ROUTING_END + '\n\nTail note.\n');
    const third = installRoutingRule(file);
    assert.equal(third.changed, true);
    const content3 = fs.readFileSync(file, 'utf8');
    assert.ok(content3.includes('Do not delete me.'));
    assert.ok(content3.includes('Tail note.'));
    assert.equal(content3.split(ROUTING_START).length - 1, 1);
    assert.ok(!content3.includes('old block'));

    assert.ok(defaultRoutingTargets({ global: false, cwd: tmp })[0].endsWith('AGENTS.md'));
    assert.ok(defaultRoutingTargets({ global: true, home: tmp })[0].endsWith(path.join('.claude', 'CLAUDE.md')));
    assert.deepEqual(mcpConfigSnippet('/x/bin/wind.mjs'), { mcpServers: { wind: { command: 'node', args: ['/x/bin/wind.mjs', 'mcp'] } } });
    assert.deepEqual(mcpConfigSnippet(null), { mcpServers: { wind: { command: 'npx', args: ['-y', 'wind-ai', 'mcp'] } } });

    // CLI: wind init (dry) prints the routing block; --write --target installs it
    const dry = execFileSync(process.execPath, [CLI, 'init'], { encoding: 'utf8' });
    assert.ok(dry.includes(ROUTING_START));
    assert.ok(dry.includes('wind_research'));
    const cliTarget = path.join(tmp, 'nested', 'CLAUDE.md');
    const written = JSON.parse(execFileSync(process.execPath, [CLI, 'init', '--write', '--target', cliTarget], { encoding: 'utf8' }));
    assert.equal(written.ok, true);
    assert.equal(written.written[0].changed, true);
    assert.ok(fs.readFileSync(cliTarget, 'utf8').includes(ROUTING_START));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('launch fixes: exact-token brand matching, GitHub read routing, Reddit graceful fallback, strict receipt verification', async () => {
  // ---- 1) Short proper-noun exact matching ("Hypit" must not match "hypothesis") ----
  assert.equal(isExactTokenQuery('Hypit'), true);
  assert.equal(isExactTokenQuery('karpathy'), true);
  assert.equal(isExactTokenQuery('hypit-ai/hypit'), true);
  assert.equal(isExactTokenQuery('小米汽车'), false);
  assert.equal(isExactTokenQuery('how did hypit go viral'), false);
  assert.equal(textHasToken('the silurian hypothesis (2020)', 'hypit'), false);
  assert.equal(textHasToken('riemann hypothesis', 'hypit'), false);
  assert.equal(textHasToken('hypitokens are fine', 'hypit'), false);
  assert.equal(textHasToken('hypit.ai — clone any viral video', 'hypit'), true);
  assert.equal(textHasToken('https://github.com/hypit-ai/hypit', 'hypit'), true);
  assert.equal(textHasToken('hypit-ai/hypit: the repo', 'hypit-ai/hypit'), true);
  assert.equal(textHasToken('机器人行业观察', '机器人'), true);
  assert.deepEqual(extractQueryTerms('@karpathy'), ['karpathy']);
  assert.deepEqual(extractQueryTerms('hypit-ai/hypit'), ['hypit-ai/hypit', 'hypit-ai', 'hypit']);

  const hypothesisStory = { source: 'hn', kind: 'story', id: 'h1', title: 'The Silurian Hypothesis (2020)', url: 'https://example.com/silurian', snippet: 'A thought experiment about ancient civilizations', published_at: new Date().toISOString(), metrics: { points: 400, comments: 200 }, signal_role: 'primary_or_launch' };
  const hypitStory = { source: 'web', kind: 'article', id: 'h2', title: 'Hypit.ai — clone any viral video', url: 'https://hypit.ai/', snippet: 'Show HN: Hypit lets agents clone viral videos', published_at: '2026-09-15T00:00:00Z', metrics: {}, signal_role: 'web_context' };
  assert.equal(queryRelevance(hypothesisStory, 'Hypit'), 0);
  assert.equal(queryRelevance(hypitStory, 'Hypit'), 1);
  assert.ok(scoreSignal(hypitStory, 'Hypit') > scoreSignal(hypothesisStory, 'Hypit'));
  const rankedHypit = rankAndDedupeSignals([hypothesisStory, hypitStory], 'Hypit');
  assert.equal(rankedHypit.length, 1, 'fuzzy "hypothesis" noise must be dropped for brand query');
  assert.equal(rankedHypit[0].id, 'h2');
  // Multi-word / CJK queries keep substring matching
  assert.ok(queryRelevance({ title: '小米汽车发布' }, '小米') > 0);
  assert.ok(queryRelevance({ title: 'Hypit went viral' }, 'how did hypit go viral') > 0);

  // ---- 2) `wind read` GitHub routing + JS/Cloudflare meta fallback ----
  assert.deepEqual(parseGithubReadTarget('https://github.com/hypit-ai/hypit'), { type: 'repo', owner: 'hypit-ai', repo: 'hypit' });
  assert.deepEqual(parseGithubReadTarget('https://github.com/hypit-ai/hypit/tree/main'), { type: 'repo', owner: 'hypit-ai', repo: 'hypit' });
  assert.deepEqual(parseGithubReadTarget('https://github.com/hypit-ai/hypit/blob/main/docs/overview.md'), { type: 'blob', owner: 'hypit-ai', repo: 'hypit', branch: 'main', filePath: 'docs/overview.md' });
  assert.deepEqual(parseGithubReadTarget('https://github.com/hypit-ai/hypit/issues/367'), { type: 'issue', owner: 'hypit-ai', repo: 'hypit', number: 367 });
  assert.equal(parseGithubReadTarget('https://github.com/onlyowner'), null);
  assert.equal(parseGithubReadTarget('https://example.com/a/b'), null);
  const shellHtml = '<html><head><title>Just a moment...</title><meta property="og:title" content="Hypit — Clone any viral video"><meta name="description" content="1 command, 100 variants, 100M views."></head><body><div id="cf-browser-verification">Enable JavaScript and cookies to continue</div></body></html>';
  const meta = extractHtmlMeta(shellHtml, 'https://hypit.ai');
  assert.equal(meta.title, 'Hypit — Clone any viral video');
  assert.equal(meta.description, '1 command, 100 variants, 100M views.');

  // ---- 3) Reddit provider never throws / pollutes when rate-limited ----
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('fetch failed (429)'); };
    const limited = await redditProvider.search('Hypit', { limit: 5 });
    assert.deepEqual(limited, []);
    globalThis.fetch = async (url) => {
      if (String(url).includes('old.reddit.com')) {
        return { ok: true, status: 200, json: async () => ({ data: { children: [{ data: { id: 'abc', title: 'Hypit thread', author: 'u1', created_utc: 1700000000, permalink: '/r/LocalLLaMA/comments/abc/x/', selftext: 'body', subreddit: 'LocalLLaMA', score: 10, num_comments: 3 } }] } }) };
      }
      return { ok: false, status: 429, text: async () => 'Too Many Requests' };
    };
    const fallback = await redditProvider.search('Hypit', { limit: 5 });
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].source, 'reddit');
    assert.equal(fallback[0].id, 'reddit-abc');
  } finally {
    globalThis.fetch = origFetch;
  }

  // ---- 4) --strict receipt URL verification against the sweep result set ----
  assert.equal(normalizeReceiptUrl('https://www.Example.com/a/b/?utm_source=x&ref=y#frag'), 'example.com/a/b');
  assert.equal(normalizeReceiptUrl('https://twitter.com/foo/status/1/'), 'x.com/foo/status/1');
  assert.equal(normalizeReceiptUrl('https://news.ycombinator.com/item?id=50990681'), 'news.ycombinator.com/item?id=50990681');
  const sweepPayload = {
    items: [
      { url: 'https://arxiv.org/abs/2412.19437', discussion_url: 'https://news.ycombinator.com/item?id=1' },
      { url: 'https://github.com/hypit-ai/hypit' },
    ],
  };
  const extracted = extractSweepUrls(sweepPayload);
  assert.ok(extracted.includes('https://arxiv.org/abs/2412.19437'));
  assert.ok(extracted.includes('https://news.ycombinator.com/item?id=1'));
  assert.ok(extracted.includes('https://github.com/hypit-ai/hypit'));

  const v1 = verifyReceiptUrls([{ url: 'https://arxiv.org/abs/2412.19437/' }, { url: 'https://news.ycombinator.com/item?id=1' }], extracted);
  assert.equal(v1.skipped, false);
  assert.equal(v1.verified, 2);
  assert.deepEqual(v1.unverified, []);
  const v2 = verifyReceiptUrls([{ url: 'https://hallucinated.example/paper' }], extracted);
  assert.deepEqual(v2.unverified, ['https://hallucinated.example/paper']);
  assert.equal(verifyReceiptUrls([{ url: 'https://x.com/a' }], []).skipped, true);

  const baseDossier = {
    slug: 'receipt-test',
    title: 'Receipt Test',
    tldr_narrative: 'Claim',
    tldr_facts: 'Reality',
    roast_verdict: '宣称自研引擎，git log 里还留着上游作者的 TODO。',
    palette: [{ aspect: 'A', narrative: 'X', facts: 'Y' }],
    timeline: [{ time: '2026-12-20', actor: 'Repo', source: 'GitHub', event: 'Initial commit' }],
    receipts: [{ source: 'arxiv', title: 'Paper', url: 'https://arxiv.org/abs/2412.19437' }],
    open_unknowns: ['n/a'],
  };
  const strictUnverified = validateDossier({ ...baseDossier, receipts: [{ source: 'web', title: 'Hallucinated', url: 'https://hallucinated.example/x' }] }, { strict: true, sweepUrls: extracted });
  assert.equal(strictUnverified.ok, false);
  assert.ok(strictUnverified.errors.some((e) => e.includes('Unverified receipt URL') && e.includes('hallucinated.example')));
  assert.equal(strictUnverified.receipt_verification.unverified.length, 1);
  const strictVerified = validateDossier(baseDossier, { strict: true, sweepUrls: extracted });
  assert.equal(strictVerified.ok, true);
  assert.equal(strictVerified.receipt_verification.verified, 1);
  // dossier.sweep_urls is used when no explicit sweepUrls are passed
  const strictSelf = validateDossier({ ...baseDossier, sweep_urls: ['https://arxiv.org/abs/2412.19437'] }, { strict: true });
  assert.equal(strictSelf.ok, true);
  assert.equal(strictSelf.receipt_verification.verified, 1);
  // no evidence set at all → skipped with a warning (never silently pretends to verify)
  const strictSkipped = validateDossier(baseDossier, { strict: true });
  assert.equal(strictSkipped.ok, true);
  assert.ok(strictSkipped.warnings.some((w) => w.includes('verification skipped')));
  assert.equal(strictSkipped.receipt_verification, null);
  // non-strict never enforces receipt verification
  assert.equal(validateDossier({ ...baseDossier, receipts: [{ url: 'https://hallucinated.example/x' }], sweep_urls: [] }, { strict: false, sweepUrls: extracted }).ok, true);

  // World Ledger exposes sweep URLs (incl. HN discussion_url) for the CLI/MCP fallback
  const tmpLedger = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-ledger-'));
  try {
    const ledger = await openLedger(path.join(tmpLedger, 'ledger.sqlite'));
    if (ledger) {
      ledger.upsertSignals([
        { source: 'hn', kind: 'story', id: 'hn-1', title: 'Hypit story', url: 'https://hypit.ai/', discussion_url: 'https://news.ycombinator.com/item?id=42', snippet: 's', published_at: new Date().toISOString() },
        { source: 'web', kind: 'article', id: 'web-1', title: 'Article', url: 'https://example.com/article', snippet: 's' },
      ]);
      const urls = ledger.listSignalUrls();
      assert.ok(urls.includes('https://hypit.ai/'));
      assert.ok(urls.includes('https://news.ycombinator.com/item?id=42'));
      assert.ok(urls.includes('https://example.com/article'));
      ledger.close();
    }
  } finally {
    fs.rmSync(tmpLedger, { recursive: true, force: true });
  }
});

test('CLI smoke: --version, doctor & strict compile all 3 public showcases', () => {
  const verOut = execFileSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(verOut, WIND_VERSION);

  const doctorOut = execFileSync(process.execPath, [CLI, 'doctor'], { encoding: 'utf8' });
  const doctor = JSON.parse(doctorOut);
  assert.equal(doctor.wind_version, WIND_VERSION);
  assert.ok(doctor.providers.openreview.includes('ready'));

  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'wind-cli-'));
  try {
    for (const file of [
      'junhan-sun-jepa-live-check.json',
      'deepseek-r1-6m-cost-check.json',
      'pearai-vs-continue-palette.json',
    ]) {
      const compileOut = execFileSync(
        process.execPath,
        [CLI, 'compile', path.join(ROOT, 'examples', file), '--strict', '--out-dir', tmpOut],
        { encoding: 'utf8' }
      );
      const res = JSON.parse(compileOut);
      assert.equal(res.ok, true);
      assert.ok(fs.existsSync(res.ai_context_pack));
      assert.ok(fs.existsSync(res.human_dossier_html));
    }
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test('native timeline: time-truncated search per window + scene reconstruction (wind.timeline.v1)', async () => {
  // --- Window math ---
  assert.equal(parseTimelineDays('30d'), 30);
  assert.equal(parseTimelineDays('12w'), 84);
  assert.equal(parseTimelineDays('24h'), 1);
  assert.equal(parseTimelineDays(''), 30);
  assert.equal(parseTimelineDays('garbage'), 30);

  const now = Date.parse('2026-12-24T00:00:00.000Z');
  const daily = buildTimelineWindows(7, { nowMs: now });
  assert.equal(daily.length, 7);
  assert.equal(daily[0].label, '2026-12-17');
  assert.equal(daily[6].label, '2026-12-23');
  assert.equal(daily[0].start_ms, now - 7 * 86400000);
  assert.equal(daily[6].end_ms, now);
  for (let i = 1; i < daily.length; i++) assert.equal(daily[i].start_ms, daily[i - 1].end_ms, 'windows must be contiguous, oldest first');

  const monthly = buildTimelineWindows(30, { nowMs: now });
  assert.equal(monthly.length, 10);
  assert.ok(monthly[0].label.includes('→'));
  assert.equal(buildTimelineWindows(90, { nowMs: now }).length, 12);
  assert.equal(buildTimelineWindows(30, { nowMs: now, buckets: 4 }).length, 4);
  assert.equal(buildTimelineWindows(3, { nowMs: now, buckets: 40 }).length, 3, 'never finer than 1 day');
  assert.equal(buildTimelineWindows(365, { nowMs: now, buckets: 12 }).length, 12);

  // --- Time-truncation clauses (native date operators) ---
  const win = monthly[0];
  const startSec = Math.floor(win.start_ms / 1000);
  const endSec = Math.floor(win.end_ms / 1000);
  const hn = timeTruncatedQuery('hn', 'Hypit', win);
  assert.equal(hn.numeric_filters, `created_at_i>${startSec},created_at_i<${endSec}`);
  assert.ok(hn.url.includes('tags=story'));
  const gh = timeTruncatedQuery('github', 'Hypit', win);
  assert.ok(/^Hypit created:\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(gh.q));
  assert.ok(gh.q.includes(`created:${win.start_iso.slice(0, 10)}..${win.end_iso.slice(0, 10)}`));
  const ax = timeTruncatedQuery('arxiv', 'JEPA', win);
  assert.ok(/^submittedDate:\[\d{12} TO \d{12}\]$/.test(ax.date_filter));
  assert.equal(ax.date_filter, buildArxivDateFilter(win));
  const xq = timeTruncatedQuery('x', 'Hypit', win);
  assert.ok(/^Hypit since:\d{4}-\d{2}-\d{2} until:\d{4}-\d{2}-\d{2}$/.test(xq.query));
  assert.equal(xq.query, buildXTimeQuery('Hypit', win));
  const rd = timeTruncatedQuery('reddit', 'Hypit', win);
  assert.deepEqual(rd.post_filter, { min_created_utc: startSec, max_created_utc: endSec });

  // --- Per-window fetch + scene reconstruction (native: each window is fetched with its own bounds) ---
  const w20 = buildTimelineWindows(20, { nowMs: now, buckets: 4 });
  const fetchCalls = [];
  const fetchedWindows = [];
  const mk = (source, title, url, author, ms, snippet, metrics) => ({ source, kind: 'story', title, url, author, published_at: new Date(ms).toISOString(), snippet, metrics });
  const r = await runTimeline('Hypit', {
    since: '20d',
    buckets: 4,
    nowMs: now,
    noLedger: true,
    impl: {
      fetchWindow: async (q, w) => {
        fetchCalls.push(q);
        fetchedWindows.push(w);
        // Window-local data only — proves the chronicle is native, not a flat post-hoc sort.
        if (w.index === 0) {
          return [
            mk('hn', 'Hypit launches', 'https://news.ycombinator.com/item?id=1', 'pg', w.start_ms + 1000, 'this is a scam and unacceptable license violation', { points: 300, comments: 80 }),
            mk('hn', 'Hypit pushback', 'https://news.ycombinator.com/item?id=2', 'dang', w.start_ms + 2000, 'overhyped wrapper, does not reproduce', { points: 40, comments: 25 }),
          ];
        }
        if (w.index === 2) {
          return [
            mk('github', 'hypit-ai/hypit — video DSL', 'https://github.com/hypit-ai/hypit', 'hypit-ai', w.start_ms + 5000, 'open sourced', { stars: 13936, forks: 4005 }),
            mk('x', '@founder: breakthrough launch', 'https://x.com/founder/status/1', '@founder', w.start_ms + 6000, 'amazing breakthrough game-changer', { likes: 5000, retweets: 800 }),
          ];
        }
        return [];
      },
      fetchGlobal: async () => [
        // Web article published inside window 1 (index 1) → must land in window 1, not the latest one
        { source: 'web', kind: 'article', title: 'Hypit analysis', url: 'https://example.com/a', author: 'web', published_at: new Date(w20[1].start_ms + 10).toISOString(), snippet: 'hype hype', metrics: {} },
        { source: 'web', kind: 'article', title: 'undated page', url: 'https://example.com/undated', author: 'web', snippet: 'no date', metrics: {} },
        { source: 'web', kind: 'article', title: 'ancient page', url: 'https://example.com/ancient', author: 'web', published_at: '2020-01-01T00:00:00Z', snippet: 'too old', metrics: {} },
      ],
    },
  });

  assert.equal(r.schema, 'wind.timeline.v1');
  assert.equal(r.native, true);
  assert.equal(r.days, 20);
  assert.equal(r.window_count, 4);
  assert.equal(r.windows.length, 4);
  assert.equal(fetchCalls.length, 4);
  assert.deepEqual(fetchedWindows.map((w) => w.index), [0, 1, 2, 3], 'fetchWindow receives each window with its own start/end');
  for (const w of fetchedWindows) {
    assert.ok(w.start_ms < w.end_ms);
    assert.ok(w.start_iso && w.end_iso);
  }

  // Window 0 scene: anger/skepticism mood computed from window-0 signals only
  const w0 = r.windows[0];
  assert.equal(w0.count, 2);
  assert.ok(['anger_backlash', 'skepticism_critique'].includes(w0.mood.dominant_mood));
  assert.ok(w0.mood.controversy_index > 0);
  assert.equal(w0.top_voices[0].author, 'pg');
  assert.ok(w0.scene_summary_zh.includes(w0.mood.label_zh));
  assert.ok(w0.receipts.includes('https://news.ycombinator.com/item?id=1'));
  assert.ok(w0.quotes.length >= 1);
  assert.equal(w0.mood_shift, null);

  // Window 1 got the global web item bucketed by published_at (not dropped into the latest window)
  assert.equal(r.windows[1].count, 1);
  assert.equal(r.windows[1].top_signals[0].url, 'https://example.com/a');
  // Window 2 scene: excitement mood, GitHub repo top voice
  const w2 = r.windows[2];
  assert.equal(w2.count, 2);
  assert.equal(w2.mood.dominant_mood, 'excitement_support');
  assert.ok(w2.mood_shift.changed, 'mood shift detected vs window 1');
  assert.ok(w2.top_voices.some((v) => v.author === '@founder'));
  // Window 3: empty window is reported as silence, not invented
  assert.equal(r.windows[3].count, 0);
  assert.ok(r.windows[3].scene_summary_zh.includes('0 条'));
  // Undated + pre-window items are not placed into any scene
  assert.equal(r.undated_count, 1);
  assert.equal(r.before_window_count, 1);
  assert.equal(r.total_signals, 5);

  // Anchors & inflections
  assert.equal(r.anchors.day0.url, 'https://news.ycombinator.com/item?id=1');
  assert.equal(r.anchors.day0.window, w0.window);
  assert.equal(r.anchors.peak.window, w2.window, 'window 2 has the highest engagement (GitHub stars/forks + X likes/retweets)');
  assert.equal(r.anchors.peak.mood, 'excitement_support');
  assert.equal(r.anchors.latest.url, 'https://x.com/founder/status/1');
  assert.ok(r.inflections.some((i) => i.reason === 'mood_shift' && i.window === w2.window));
  assert.ok(r.summary_zh.includes('原生时间序列'));
  assert.equal(r.truncation.clauses.hn, 'numericFilters=created_at_i>start,created_at_i<end');
  assert.deepEqual(r.truncation.per_window, ['hn', 'github', 'x']);

  // Markdown pack
  assert.ok(r.markdown.includes('schema: wind.timeline-pack.v1'));
  assert.ok(r.markdown.includes('## 3. WINDOW SCENES'));
  assert.ok(r.markdown.includes('Hypit launches'));
  assert.ok(r.markdown.includes('风向'));
  assert.equal(compileTimelineMarkdown(r), r.markdown);

  // Compact form for wind_research strips full window signals
  const c = compactTimeline(r);
  assert.equal(c.windows.length, 4);
  assert.equal(c.windows[0].signals, undefined);
  assert.equal(c.windows[0].mood.label_zh, w0.mood.label_zh);
  assert.equal(c.native, true);

  // Native Chronicle beats (scene-preserving)
  const beats = timelineToChronicleBeats(r);
  assert.equal(beats.length, 3, 'empty windows produce no beats');
  assert.equal(beats[0].mood_label, w0.mood.label_zh);
  assert.equal(beats[0].controversy_index, w0.mood.controversy_index);
  assert.ok(beats[0].quote && beats[0].quote.text);
  assert.ok(beats[0].voices.includes('pg'));
  assert.ok(beats[0].receipts.includes('https://news.ycombinator.com/item?id=1'));
  assert.ok(beats[1].event.includes('https://example.com/a'));

  // URL extraction
  const urls = extractTimelineUrls(r);
  assert.ok(urls.includes('https://github.com/hypit-ai/hypit'));
  assert.ok(urls.includes('https://example.com/a'));
  assert.ok(urls.includes('https://example.com/undated'), 'undated signals are kept in undated_signals (verifiable but not placed into any window scene)');
  assert.ok(!urls.includes('https://example.com/ancient'), 'signals older than the span are outside the timeline');
  assert.ok(!r.windows.some((w) => w.top_signals.some((s) => s.url === 'https://example.com/undated')));

  // engagementScore sanity
  assert.ok(engagementScore({ metrics: { points: 100, comments: 10 } }) > engagementScore({ metrics: { points: 10 } }));

  // buildWindowScene with empty input
  const empty = buildWindowScene(win, [], {});
  assert.equal(empty.count, 0);
  assert.equal(empty.mood.dominant_mood, 'neutral_factual');

  // GitHub Search budget: >6 windows without a token → GitHub falls back to one whole-span range query
  const rMany = await runTimeline('Hypit', {
    since: '30d',
    nowMs: now,
    noLedger: true,
    impl: { fetchWindow: async () => [], fetchGlobal: async () => [] },
  });
  assert.equal(rMany.window_count, 10);
  assert.deepEqual(rMany.truncation.per_window, ['hn', 'x']);
  assert.deepEqual(rMany.truncation.range_then_bucketed, ['github', 'arxiv']);
  const rSmall = await runTimeline('Hypit', {
    since: '10d',
    buckets: 4,
    nowMs: now,
    noLedger: true,
    impl: { fetchWindow: async () => [], fetchGlobal: async () => [] },
  });
  assert.deepEqual(rSmall.truncation.per_window, ['hn', 'github', 'x']);

  // Absolute range: --from/--to slices historical events (e.g. daily windows around a launch)
  const seenRange = [];
  const rRange = await runTimeline('Hypit', {
    from: '2026-09-12',
    to: '2026-09-16',
    buckets: 4,
    noLedger: true,
    impl: {
      fetchWindow: async (q, w) => { seenRange.push(w); return []; },
      fetchGlobal: async () => [],
    },
  });
  assert.equal(rRange.window_count, 4);
  assert.equal(rRange.windows[0].window, '2026-09-12');
  assert.equal(rRange.windows[3].window, '2026-09-15');
  assert.equal(rRange.from, '2026-09-12T00:00:00.000Z');
  assert.equal(rRange.to, '2026-09-16T00:00:00.000Z');
  assert.equal(seenRange[0].start_ms, Date.parse('2026-09-12T00:00:00.000Z'));
  assert.equal(seenRange[3].end_ms, Date.parse('2026-09-16T00:00:00.000Z'));
  assert.equal(seenRange[0].end_ms, seenRange[1].start_ms);

  await assert.rejects(() => runTimeline('   '), /non-empty/);
});

test('native timeline in compile: scene fields rendered in .wind.md + dossier.html, strict timeline URL verification, CLI --timeline', () => {
  const timelineSource = {
    schema: 'wind.timeline.v1',
    query: 'Hypit',
    since: '10d',
    windows: [
      {
        window: '2026-12-10 → 2026-12-14',
        start: '2026-12-10T00:00:00.000Z',
        end: '2026-12-14T00:00:00.000Z',
        count: 2,
        mood: { dominant_mood: 'skepticism_critique', label_zh: '高度质疑与拆台主导', label_en: 'Skepticism', controversy_index: 64 },
        top_signals: [{ source: 'hn', title: 'Hypit pushback', url: 'https://news.ycombinator.com/item?id=2' }],
        quotes: [{ quote: 'overhyped wrapper', author: 'dang', source: 'hn', url: 'https://news.ycombinator.com/item?id=2' }],
        receipts: ['https://news.ycombinator.com/item?id=2'],
        signals: [{ source: 'hn', title: 'Hypit pushback', url: 'https://news.ycombinator.com/item?id=2' }],
      },
    ],
  };
  const dossier = {
    schema: 'wind.dossier.v1',
    slug: 'hypit-native-timeline-check',
    title: 'Hypit: Native Timeline Check',
    tldr_facts: 'Facts only.',
    tldr_narrative: 'Narrative only.',
    roast_verdict: 'Short verdict.',
    timeline_source: timelineSource,
    timeline: [
      {
        time: '2026-12-10',
        window: '2026-12-10 → 2026-12-14',
        source: 'hn',
        event: 'Hypit pushback',
        note: '当时风向：高度质疑与拆台主导',
        mood: 'skepticism_critique',
        mood_label: '高度质疑与拆台主导',
        controversy_index: 64,
        quote: { text: 'overhyped wrapper', author: 'dang', url: 'https://news.ycombinator.com/item?id=2' },
        voices: ['dang', 'pg'],
        url: 'https://news.ycombinator.com/item?id=2',
        receipts: ['https://news.ycombinator.com/item?id=2'],
      },
    ],
    receipts: [{ source: 'hn', title: 'Hypit pushback', url: 'https://news.ycombinator.com/item?id=2', quote: 'overhyped wrapper' }],
    open_unknowns: ['Whether the launch was paid.'],
    sources_used: ['hn'],
    sweep_urls: ['https://news.ycombinator.com/item?id=2'],
  };

  // .wind.md renders the scene (mood, voices, quote, link)
  const md = compileContextPackMarkdown(dossier);
  assert.ok(md.includes('Native timeline attached (wind.timeline.v1 · 10d)'));
  assert.ok(md.includes('Scene: 风向 高度质疑与拆台主导 (争议 64/100) · Voices: dang, pg'));
  assert.ok(md.includes('Quote: "overhyped wrapper" — dang (https://news.ycombinator.com/item?id=2)'));
  assert.ok(md.includes('Link: https://news.ycombinator.com/item?id=2'));

  // HTML renders mood chip, quote, voices, link
  const html = compileDossierHtml(dossier);
  assert.ok(html.includes('tl-mood'));
  assert.ok(html.includes('高度质疑与拆台主导 · 争议 64/100'));
  assert.ok(html.includes('tl-quote'));
  assert.ok(html.includes('“overhyped wrapper”'));
  assert.ok(html.includes('Voices: dang · pg'));

  // Strict verification: beat URLs exist in the native timeline → ok
  const okCheck = validateDossier(dossier, { strict: true });
  assert.equal(okCheck.ok, true, okCheck.errors.join('; '));
  assert.equal(okCheck.timeline_verification.checked, 3, 'beat url + quote.url + receipt url counted');
  assert.ok(okCheck.timeline_verification.verified >= 2);
  assert.deepEqual(okCheck.timeline_verification.unverified, []);

  // Hallucinated timeline URL → rejected in strict mode
  const bad = {
    ...dossier,
    timeline: [{ ...dossier.timeline[0], url: 'https://hallucinated.example/beat', quote: { text: 'fake', url: 'https://hallucinated.example/quote' } }],
  };
  const badCheck = validateDossier(bad, { strict: true });
  assert.equal(badCheck.ok, false);
  assert.ok(badCheck.errors.some((e) => e.includes('Unverified timeline URL (not found in native timeline): https://hallucinated.example/beat')));
  assert.ok(badCheck.errors.some((e) => e.includes('Unverified timeline URL (not found in native timeline): https://hallucinated.example/quote')));
  assert.deepEqual(badCheck.timeline_verification.unverified.sort(), ['https://hallucinated.example/beat', 'https://hallucinated.example/quote']);

  // Non-strict mode does not run timeline verification
  const soft = validateDossier(bad, { strict: false });
  assert.equal(soft.timeline_verification, null);

  // MCP wind_compile accepts timeline arg + returns timeline_verification
  // (exercised via handleJsonRpcMessage without touching disk packs by failing verification first)
  return (async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 77,
      method: 'tools/call',
      params: { name: 'wind_compile', arguments: { dossier: bad, timeline: timelineSource, strict: true } },
    });
    const payload = JSON.parse(res.result.content[0].text);
    assert.equal(payload.ok, false);
    assert.ok(payload.timeline_verification.unverified.length === 2);
  })();
});

test('wind_level: insider level check (这玩意到底啥水平 / 圈内人怎么评价) — threads, stance, grade, follow-ups', async () => {
  // Thread target picker: HN / GitHub issues+PRs / OpenReview only, deduped, capped
  const items = [
    { url: 'https://news.ycombinator.com/item?id=111', title: 'hn a' },
    { url: 'https://news.ycombinator.com/item?id=111', title: 'hn a dup' },
    { url: 'https://github.com/acme/tool/issues/7', title: 'gh issue' },
    { url: 'https://github.com/acme/tool/pull/9', title: 'gh pr' },
    { url: 'https://openreview.net/forum?id=abc123', title: 'or' },
    { url: 'https://example.com/blog', title: 'blog' },
  ];
  assert.deepEqual(pickThreadTargets(items, [], 3), [
    'https://news.ycombinator.com/item?id=111',
    'https://github.com/acme/tool/issues/7',
    'https://github.com/acme/tool/pull/9',
  ]);
  assert.equal(pickThreadTargets(items, [], 10).length, 4);
  // deep_threads already fetched by the sweep can seed targets too (deduped against items)
  const seeded = pickThreadTargets([], [{ url: 'https://openreview.net/forum?id=zzz' }], 5);
  assert.deepEqual(seeded, ['https://openreview.net/forum?id=zzz']);

  // Grade table is monotonic and covers the full 0-100 range
  assert.equal(gradeForScore(85).grade, 'frontier');
  assert.equal(gradeForScore(70).grade, 'solid');
  assert.equal(gradeForScore(55).grade, 'incremental');
  assert.equal(gradeForScore(40).grade, 'questionable');
  assert.equal(gradeForScore(10).grade, 'hype');
  assert.equal(gradeForScore(null).grade, 'insufficient');
  assert.equal(LEVEL_GRADES.frontier.grade, 'frontier');
  assert.ok(LEVEL_GRADES.insufficient.zh.includes('无法定级'));

  const calls = { sweep: null, threads: [], rep: 0 };
  const impl = {
    sweep: async (q, opts) => {
      calls.sweep = { q, opts };
      return {
        schema: 'wind.sweep.v2',
        query: q,
        total_items: 4,
        sources: { hn: { status: 'ok', count: 1 }, github: { status: 'ok', count: 1 }, openreview: { status: 'ok', count: 1 }, x: { status: 'unconfigured', count: 0 } },
        signal_breakdown: { primary_or_launch: 2, comment_pushback: 2, user_browsing_memory: 0 },
        sentiment_pulse: { dominant_mood: 'skepticism_critique', dominant_label_zh: '高度质疑与拆台主导', controversy_index: 58 },
        deep_threads: [],
        deep_pages: [],
        items: [
          { source: 'hn', kind: 'story', title: 'Show HN: Acme', url: 'https://news.ycombinator.com/item?id=111', published_at: '2026-12-01T00:00:00Z', score: 9 },
          { source: 'github', kind: 'issue', title: 'Reproduction issue', url: 'https://github.com/acme/tool/issues/7', score: 7 },
          { source: 'openreview', kind: 'paper', title: 'Acme paper', url: 'https://openreview.net/forum?id=abc123', score: 6 },
          { source: 'web', kind: 'page', title: 'Blog take', url: 'https://example.com/blog' },
        ],
      };
    },
    thread: async (url, opts) => {
      calls.threads.push(url);
      const map = {
        'https://news.ycombinator.com/item?id=111': {
          source: 'hn', title: 'Show HN: Acme', url,
          comments: [
            { author: 'pg', kind: 'comment', url: 'https://news.ycombinator.com/item?id=1', snippet: 'This is solid work, impressive and thoughtful. I love it.' },
            { author: 'tptacek', kind: 'comment', url: 'https://news.ycombinator.com/item?id=2', snippet: 'Overrated marketing fluff, misleading and fake benchmarks.' },
          ],
        },
        'https://github.com/acme/tool/issues/7': {
          source: 'github', title: 'Reproduction issue', url,
          comments: [
            { author: 'dev1', kind: 'comment', url: 'https://github.com/acme/tool/issues/7#issuecomment-1', snippet: '水货，名不副实，差评。' },
            { author: 'dev2', kind: 'comment', url: 'https://github.com/acme/tool/issues/7#issuecomment-2', snippet: 'Works great, excellent docs.' },
          ],
        },
        'https://openreview.net/forum?id=abc123': {
          source: 'openreview', title: 'Acme paper', url,
          comments: [
            { author: 'Reviewer A', kind: 'review', url: 'https://openreview.net/forum?id=abc123&noteId=r1', snippet: 'The paper is solid and insightful.' },
            { author: 'Reviewer B', kind: 'review', url: 'https://openreview.net/forum?id=abc123&noteId=r2', snippet: '牛逼但是失望。' },
          ],
        },
      };
      return map[url] || { source: 'web', title: url, url, comments: [] };
    },
    rep: async (q) => {
      calls.rep += 1;
      return { reputation_score: 62, verdict: 'neutral', verdict_badge: '🔵 中性信息为主', evidence_strength: 'medium', total_signals: 12, sources_unconfigured: ['x', 'xhs'], representative_quotes: [] };
    },
  };

  const r = await runLevel('Acme tool', { impl });
  assert.equal(r.schema, 'wind.level.v1');
  assert.equal(r.query, 'Acme tool');
  assert.equal(calls.sweep.q, 'Acme tool');
  assert.equal(calls.sweep.opts.deep, true);
  assert.equal(calls.rep, 1);
  assert.deepEqual(calls.threads, [
    'https://news.ycombinator.com/item?id=111',
    'https://github.com/acme/tool/issues/7',
    'https://openreview.net/forum?id=abc123',
  ]);
  // 6 voices: 3 support, 2 skeptical, 1 mixed
  assert.equal(r.insider_take.threads_scanned, 3);
  assert.equal(r.insider_take.voices_total, 6);
  assert.deepEqual(r.insider_take.stance_counts, { support: 3, skeptical: 2, mixed: 1, neutral: 0 });
  assert.equal(r.insider_take.room_mood, 'skepticism_critique');
  assert.equal(r.insider_take.controversy_index, 58);
  // insider score = 50 + 40*(3-2)/6 = 56.67 → blend 0.65*56.67 + 0.35*62 = 58.53 → 59
  assert.equal(r.verdict.score, 59);
  assert.equal(r.verdict.grade, 'incremental');
  assert.ok(r.verdict.label_zh.includes('增量'));
  assert.equal(r.verdict.confidence, 'medium');
  assert.ok(r.verdict.rationale.some((l) => l.includes('看好')));
  assert.ok(r.verdict.rationale.some((l) => l.includes('风评')));
  // Every voice carries a stance + clickable receipt
  assert.equal(r.insider_voices.length, 6);
  const pg = r.insider_voices.find((v) => v.author === 'pg');
  assert.equal(pg.stance, 'support');
  assert.equal(pg.source, 'hn');
  assert.equal(pg.url, 'https://news.ycombinator.com/item?id=1');
  assert.equal(pg.thread_url, 'https://news.ycombinator.com/item?id=111');
  assert.ok(pg.quote.includes('solid work'));
  assert.equal(r.insider_voices.find((v) => v.author === 'tptacek').stance, 'skeptical');
  assert.equal(r.insider_voices.find((v) => v.author === 'Reviewer B').stance, 'mixed');
  // Skeptical voices are surfaced first so the pushback isn't buried
  assert.equal(r.insider_voices[0].stance, 'skeptical');
  assert.ok(r.receipts.includes('https://news.ycombinator.com/item?id=2'));
  assert.ok(r.receipts.includes('https://github.com/acme/tool/issues/7#issuecomment-1'));
  // "What would settle it" default follow-up questions + drill-down commands
  assert.ok(r.what_would_settle_it.length >= 3);
  assert.ok(r.what_would_settle_it.every((q) => q.zh && q.en));
  assert.ok(r.follow_ups.some((c) => c.includes('wind thread https://news.ycombinator.com/item?id=111')));
  assert.ok(r.follow_ups.some((c) => c.startsWith('wind rep "Acme tool"')));
  assert.ok(r.caveats.some((c) => c.includes('不等于事实定性')));
  assert.deepEqual(r.sources_unconfigured.sort(), ['x', 'xhs']);
  assert.deepEqual(r.errors, []);
  assert.equal(r.evidence.top_signals.length, 4);
  assert.equal(r.reputation.reputation_score, 62);

  // No threads / no reputation → honest "insufficient" grade, still returns follow-ups
  const empty = await runLevel('obscure thing', {
    impl: {
      sweep: async (q) => ({ schema: 'wind.sweep.v2', query: q, total_items: 0, sources: {}, sentiment_pulse: null, deep_threads: [], deep_pages: [], items: [] }),
      thread: async () => { throw new Error('should not be called'); },
      rep: async () => null,
    },
  });
  assert.equal(empty.verdict.grade, 'insufficient');
  assert.equal(empty.verdict.score, null);
  assert.equal(empty.verdict.confidence, 'low');
  assert.equal(empty.insider_take.voices_total, 0);
  assert.ok(empty.what_would_settle_it.length >= 1);
  assert.ok(empty.next_steps.some((s) => s.includes('wind thread')));

  // Opt-outs + failure isolation
  const calls2 = { thread: 0, rep: 0 };
  const r2 = await runLevel('Acme tool', {
    impl: {
      ...impl,
      thread: async () => { calls2.thread += 1; return { source: 'hn', title: 'x', url: 'x', comments: [] }; },
      rep: async () => { calls2.rep += 1; return null; },
    },
    threads: 0,
    reputation: false,
  });
  assert.equal(calls2.thread, 0);
  assert.equal(calls2.rep, 0);
  assert.equal(r2.insider_take.threads_scanned, 0);

  const r3 = await runLevel('x', {
    impl: {
      sweep: async () => { throw new Error('boom'); },
      thread: async () => { throw new Error('thread boom'); },
      rep: async () => { throw new Error('rep boom'); },
    },
  });
  assert.equal(r3.verdict.grade, 'insufficient');
  assert.ok(r3.errors.some((e) => e.includes('sweep: boom')));
  assert.ok(r3.errors.some((e) => e.includes('reputation: rep boom')));
  await assert.rejects(() => runLevel('   ', { impl }), /non-empty/);

  // A single failing thread is isolated; the rest still count
  const r4 = await runLevel('Acme tool', {
    impl: {
      ...impl,
      thread: async (url, opts) => {
        if (url.includes('issues/7')) throw new Error('gh 403');
        return impl.thread(url, opts);
      },
    },
  });
  assert.equal(r4.insider_take.threads_scanned, 2);
  assert.equal(r4.insider_take.voices_total, 4);
  assert.ok(r4.errors.some((e) => e.includes('thread https://github.com/acme/tool/issues/7: gh 403')));
  // 4 voices: 2 support (pg, Reviewer A), 1 skeptical (tptacek), 1 mixed → 50 + 40*(1/4) = 60 → blend 0.65*60+0.35*62 = 60.7 → 61
  assert.equal(r4.verdict.score, 61);
  assert.equal(r4.verdict.grade, 'incremental');

  // Low-evidence 风评 alone must NOT grade something: 0 voices + rep evidence "low" → insufficient, never "hype"
  const lowRep = await runLevel('obscure thing', {
    impl: {
      sweep: async (q) => ({ schema: 'wind.sweep.v2', query: q, total_items: 0, sources: {}, sentiment_pulse: null, deep_threads: [], deep_pages: [], items: [] }),
      rep: async () => ({ reputation_score: 33, verdict: 'neutral', verdict_badge: '🔵 中性信息为主', evidence_strength: 'low', total_signals: 4, sources_unconfigured: [] }),
    },
  });
  assert.equal(lowRep.verdict.grade, 'insufficient');
  assert.equal(lowRep.verdict.score, null);
  assert.ok(lowRep.verdict.rationale.some((l) => l.includes('不计入定级')));

  // Voices present + rep evidence low → grade from the insider voices alone (no 35% rep blend)
  const voLow = await runLevel('Acme tool', {
    impl: { ...impl, rep: async () => ({ reputation_score: 20, verdict: 'neutral', verdict_badge: 'x', evidence_strength: 'low', total_signals: 2, sources_unconfigured: [] }) },
  });
  assert.equal(voLow.verdict.score, 57);
  assert.equal(voLow.verdict.grade, 'incremental');
  assert.ok(!voLow.verdict.rationale.some((l) => l.includes('风评权重')));

  // No voices + strong rep evidence → grade from 风评 alone, confidence stays low
  const repOnly = await runLevel('Acme tool', {
    impl: {
      sweep: async (q) => ({ schema: 'wind.sweep.v2', query: q, total_items: 0, sources: {}, sentiment_pulse: null, deep_threads: [], deep_pages: [], items: [] }),
      rep: async () => ({ reputation_score: 78, verdict: 'positive', verdict_badge: '🟢 口碑良好', evidence_strength: 'high', total_signals: 40, sources_unconfigured: [] }),
    },
  });
  assert.equal(repOnly.verdict.score, 78);
  assert.equal(repOnly.verdict.grade, 'solid');
  assert.equal(repOnly.verdict.confidence, 'low');
});

test('github provider: best-match repo search (stars:>10 for broad queries) + human-only issue search', async () => {
  const gh = await import('../src/providers/github.mjs');
  assert.equal(gh.isBroadRepoQuery('AI agent'), true);
  assert.equal(gh.isBroadRepoQuery('open source llm'), true);
  assert.equal(gh.isBroadRepoQuery('rag'), true);
  assert.equal(gh.isBroadRepoQuery('hypit'), false);
  assert.equal(gh.isBroadRepoQuery('hypit-ai/hypit'), false);
  assert.equal(gh.isBroadRepoQuery('https://github.com/hypit-ai/hypit'), false);
  assert.equal(gh.buildRepoSearchQuery('AI agent'), 'AI agent stars:>10');
  assert.equal(gh.buildRepoSearchQuery('hypit'), 'hypit');
  assert.match(gh.buildIssueSearchQuery('DeepSeek R1'), /-is:pr/);
  assert.match(gh.buildIssueSearchQuery('DeepSeek R1'), /-author:app\/dependabot/);
  assert.equal(gh.isBotAuthor({ login: 'dependabot[bot]', type: 'Bot' }), true);
  assert.equal(gh.isBotAuthor({ login: 'renovate[bot]' }), true);
  assert.equal(gh.isBotAuthor({ login: 'github-actions[bot]', type: 'Bot' }), true);
  assert.equal(gh.isBotAuthor({ login: 'some-bot' }), true);
  assert.equal(gh.isBotAuthor({ login: 'karpathy', type: 'User' }), false);
  assert.equal(gh.isBotAuthor({ login: 'botanist', type: 'User' }), false);

  const origFetch = globalThis.fetch;
  const urls = [];
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('/search/repositories')) {
        return { ok: true, status: 200, json: async () => ({ items: [{ id: 1, full_name: 'acme/agent', html_url: 'https://github.com/acme/agent', description: 'agent framework', stargazers_count: 500, forks_count: 20, owner: { login: 'acme' }, pushed_at: '2026-12-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' }] }) };
      }
      return { ok: true, status: 200, json: async () => ({ items: [
        { id: 10, title: 'Agent crashes on empty input', html_url: 'https://github.com/acme/agent/issues/10', body: 'steps to reproduce', user: { login: 'human', type: 'User' }, comments: 12, state: 'open', updated_at: '2026-12-02T00:00:00Z' },
        { id: 11, title: 'Bump lodash from 4.17.20 to 4.17.21', html_url: 'https://github.com/acme/agent/pull/11', body: 'deps', user: { login: 'dependabot[bot]', type: 'Bot' }, pull_request: {}, comments: 0, state: 'open' },
        { id: 12, title: 'chore(deps): update deps', html_url: 'https://github.com/acme/agent/issues/12', body: 'auto', user: { login: 'renovate[bot]', type: 'Bot' }, comments: 1, state: 'open' },
        { id: 13, title: 'Weekly digest', html_url: 'https://github.com/acme/agent/issues/13', body: 'auto', user: { login: 'ci-runner', type: 'Bot' }, comments: 0, state: 'open' },
        { id: 14, title: 'Bump foo from 1.0.0 to 2.0.0', html_url: 'https://github.com/acme/agent/issues/14', body: 'auto', user: { login: 'human', type: 'User' }, comments: 0, state: 'open' },
      ] }) };
    };
    const items = await gh.search('AI agent', { limit: 6 });
    const repoUrl = urls.find((u) => u.includes('/search/repositories'));
    assert.ok(repoUrl && !repoUrl.includes('sort=updated'), 'repo search must not sort by updated');
    assert.ok(repoUrl.includes('stars%3A%3E10'), 'broad repo query gets stars:>10 floor');
    const issueUrl = urls.find((u) => u.includes('/search/issues'));
    assert.ok(issueUrl.includes('-is%3Apr') && issueUrl.includes('dependabot'), 'issue search excludes PRs and bots');
    assert.equal(items.filter((i) => i.kind === 'repo').length, 1);
    assert.equal(items.filter((i) => i.kind === 'issue').length, 1);
    assert.equal(items.find((i) => i.kind === 'issue').author, 'human');
    assert.ok(!items.some((i) => /Bump lodash|chore\(deps\)|Weekly digest/.test(i.title)));

    // Brand-new project: stars:>10 floor returns 0 → retried unfiltered
    urls.length = 0;
    let repoCalls = 0;
    globalThis.fetch = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('/search/repositories')) {
        repoCalls += 1;
        const filtered = u.includes('stars%3A%3E10');
        return { ok: true, status: 200, json: async () => ({ items: filtered ? [] : [{ id: 2, full_name: 'new/hypit', html_url: 'https://github.com/new/hypit', description: 'brand new', stargazers_count: 3, owner: { login: 'new' }, pushed_at: '2026-12-10T00:00:00Z' }] }) };
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) };
    };
    const fresh = await gh.search('new hypit tool', { limit: 4 });
    assert.equal(repoCalls, 2);
    assert.ok(urls[0].includes('stars%3A%3E10') && !urls[1].includes('stars%3A%3E10'));
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0].title, 'new/hypit');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('arxiv + Semantic Scholar: search runs cleanly (defined s2Query, paperId field, date-filter skips S2)', async () => {
  const arxiv = await import('../src/providers/arxiv.mjs');
  const origFetch = globalThis.fetch;
  const urls = [];
  const atom = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2612.00001v1</id><title>JEPA World Models</title><summary>We study JEPA world models.</summary><published>2026-12-01T00:00:00Z</published><author><name>A. Author</name></author><category term="cs.LG"/></entry></feed>';
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('export.arxiv.org')) return { ok: true, status: 200, text: async () => atom };
      if (u.includes('semanticscholar.org')) {
        return { ok: true, status: 200, json: async () => ({ data: [
          { paperId: 'abc123', title: 'JEPA World Models', authors: [{ name: 'A. Author' }], year: 2026, citationCount: 5, publicationDate: '2026-12-01', url: 'https://www.semanticscholar.org/paper/abc123', abstract: 'dup', venue: 'NeurIPS' },
          { paperId: 'def456', title: 'A Survey of JEPA World Models', authors: [{ name: 'B. Author' }], year: 2026, citationCount: 9, publicationDate: '2026-11-20', url: '', abstract: 'survey', venue: 'ICLR' },
        ] }) };
      }
      return { ok: false, status: 404, text: async () => 'nope' };
    };
    const items = await arxiv.search('JEPA world models', { limit: 6 });
    const s2Url = urls.find((u) => u.includes('semanticscholar.org'));
    assert.ok(s2Url, 'Semantic Scholar should be queried');
    assert.ok(!/query=undefined/.test(s2Url), 's2Query must be defined');
    assert.ok(s2Url.includes('query=JEPA%20world%20models'));
    assert.ok(s2Url.includes('paperId'), 'S2 fields must include paperId');
    assert.ok(items.some((i) => i.source === 'arxiv'));
    const s2 = items.filter((i) => i.source === 'semantic_scholar');
    assert.equal(s2.length, 1, 'duplicate title deduped against arXiv; survey kept');
    assert.equal(s2[0].id, 's2-def456');
    assert.equal(s2[0].url, 'https://www.semanticscholar.org/paper/def456', 'falls back to paperId URL when S2 omits url');

    // Time-truncated query: submittedDate filter added, Semantic Scholar skipped (no date operator)
    urls.length = 0;
    const dated = await arxiv.search('JEPA world models', { limit: 4, dateRange: { start_ms: Date.parse('2026-12-01T00:00:00Z'), end_ms: Date.parse('2026-12-10T00:00:00Z') } });
    assert.ok(urls.some((u) => u.includes('submittedDate')));
    assert.ok(!urls.some((u) => u.includes('semanticscholar.org')));
    assert.ok(dated.some((i) => i.source === 'arxiv'));

    // Raw field-prefixed query (whois author probe) → S2 query is stripped of au: prefix
    urls.length = 0;
    await arxiv.search('au:"Junhan Sun"', { limit: 4 });
    const s2AuthorUrl = urls.find((u) => u.includes('semanticscholar.org'));
    assert.ok(s2AuthorUrl && !s2AuthorUrl.includes('au%3A'));
    assert.ok(s2AuthorUrl.includes('query=Junhan%20Sun'));

    // Semantic Scholar down → ArXiv results still returned, no throw
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('export.arxiv.org')) return { ok: true, status: 200, text: async () => atom };
      throw new Error('s2 503');
    };
    const fallback = await arxiv.search('JEPA world models', { limit: 4 });
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].source, 'arxiv');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('web search ranking: clean English/tech sources outrank CSDN/Douyin SEO farms for technical queries', async () => {
  const web = await import('../src/providers/web.mjs');
  assert.equal(web.isTechnicalQuery('DeepSeek R1 benchmark'), true);
  assert.equal(web.isTechnicalQuery('how to use the MCP SDK in Python'), true);
  assert.equal(web.isTechnicalQuery('三只羊 香港美诚月饼'), false);
  assert.equal(web.isTechnicalQuery('如何用 Python 调用 API'), true);
  assert.ok(web.hostQuality('https://blog.csdn.net/x/article/details/1', { technical: true }) < 0.5);
  assert.ok(web.hostQuality('https://www.douyin.com/video/123', { technical: true }) < 0.5);
  assert.ok(web.hostQuality('https://github.com/acme/agent', { technical: true }) >= 1);
  assert.ok(web.hostQuality('https://news.ycombinator.com/item?id=1', { technical: true }) >= 1);
  assert.ok(web.hostQuality('https://docs.python.org/3/library/asyncio.html', { technical: true }) >= 1);

  // CSDN has higher raw relevance but loses to clean sources; farms dropped once ≥3 clean exist
  const entries = [
    { rel: 1, item: { source: 'web', title: 'CSDN', url: 'https://blog.csdn.net/a/article/details/1' } },
    { rel: 1, item: { source: 'web', title: 'Douyin', url: 'https://www.douyin.com/video/9' } },
    { rel: 0.8, item: { source: 'web', title: 'GitHub', url: 'https://github.com/acme/agent' } },
    { rel: 0.8, item: { source: 'web', title: 'HN', url: 'https://news.ycombinator.com/item?id=1' } },
    { rel: 0.8, item: { source: 'web', title: 'Docs', url: 'https://docs.python.org/3/library/asyncio.html' } },
    { rel: 0.1, item: { source: 'web', title: 'noise', url: 'https://example.com/noise' } },
  ];
  const ranked = web.rankWebResults(entries, { query: 'python asyncio api', limit: 5 });
  assert.equal(ranked.length, 3, 'SEO farms dropped when ≥3 clean sources exist');
  assert.ok(ranked.every((i) => !/csdn|douyin/.test(i.url)));
  assert.ok(ranked.every((i) => i.url !== 'https://example.com/noise'));

  // Non-technical (Chinese news) query: farms are not dropped, just ranked below clean sources
  const zh = web.rankWebResults([
    { rel: 1, item: { source: 'web', title: 'sohu', url: 'https://www.sohu.com/a/1' } },
    { rel: 0.9, item: { source: 'web', title: 'github', url: 'https://github.com/a/b' } },
  ], { query: '三只羊 月饼 处罚', limit: 5 });
  assert.equal(zh.length, 2);
  assert.equal(zh[0].url, 'https://github.com/a/b');

  // End-to-end search() through a mocked Bing RSS feed
  const origFetch = globalThis.fetch;
  try {
    const rss = (items) => '<rss><channel>' + items.map((i) => `<item><title>${i.t}</title><link>${i.u}</link><description>${i.d}</description></item>`).join('') + '</channel></rss>';
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => rss([
      { t: 'python asyncio api 教程', u: 'https://blog.csdn.net/x/article/details/1', d: 'python asyncio api' },
      { t: 'python asyncio api 视频', u: 'https://www.douyin.com/video/1', d: 'python asyncio api' },
      { t: 'acme/agent: python asyncio api', u: 'https://github.com/acme/agent', d: 'python asyncio api' },
      { t: 'python asyncio api - Stack Overflow', u: 'https://stackoverflow.com/questions/1/python-asyncio-api', d: 'python asyncio api' },
      { t: 'asyncio — python api docs', u: 'https://docs.python.org/3/library/asyncio.html', d: 'python asyncio api' },
    ]) });
    const results = await web.search('python asyncio api', { limit: 8 });
    assert.equal(results.length, 3, 'CSDN + Douyin dropped; 3 clean sources kept');
    assert.ok(results.every((r) => !/csdn|douyin/.test(r.url)));
    assert.ok(results.some((r) => r.url.includes('github.com/acme/agent')));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('reddit provider: all-time default, browser UA, raw_json and mirror fallbacks', async () => {
  const reddit = await import('../src/providers/reddit.mjs');
  assert.equal(reddit.redditTimeRange(undefined), 'all');
  assert.equal(reddit.redditTimeRange('24h'), 'day');
  assert.equal(reddit.redditTimeRange('7d'), 'week');
  assert.equal(reddit.redditTimeRange('30d'), 'month');
  assert.equal(reddit.redditTimeRange('90d'), 'year');
  const urls = reddit.buildRedditSearchUrls('DeepSeek R1', { limit: 5 });
  assert.equal(urls.length, 3);
  assert.ok(urls[0].startsWith('https://www.reddit.com/search.json?'));
  assert.ok(urls[0].includes('t=all') && urls[0].includes('sort=relevance') && urls[0].includes('raw_json=1'));
  assert.ok(urls[1].startsWith('https://old.reddit.com/search.json?'));
  assert.ok(urls[2].startsWith('https://api.reddit.com/search?'));
  const recent = reddit.buildRedditSearchUrls('DeepSeek R1', { limit: 5, since: '7d' });
  assert.ok(recent[0].includes('t=week') && recent[0].includes('sort=new'));

  const origFetch = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), ua: init?.headers?.['User-Agent'] });
      if (String(url).startsWith('https://api.reddit.com/search')) {
        return { ok: true, status: 200, json: async () => ({ data: { children: [{ data: { id: 'z9', title: 'DeepSeek R1 discussion', author: 'u2', created_utc: 1700000000, permalink: '/r/LocalLLaMA/comments/z9/x/', selftext: '', subreddit: 'LocalLLaMA', score: 42, num_comments: 7 } }] } }) };
      }
      return { ok: false, status: 403, text: async () => 'Forbidden' };
    };
    const items = await reddit.search('DeepSeek R1', { limit: 5 });
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'reddit-z9');
    assert.equal(items[0].url, 'https://www.reddit.com/r/LocalLLaMA/comments/z9/x/');
    assert.ok(seen[0].url.includes('t=all'), 'default search is all-time, not month');
    assert.ok(/Mozilla\/5\.0/.test(seen[0].ua), 'browser-like UA is sent');
    assert.equal(seen.length, 3, 'tried www → old → api.reddit.com');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('sentiment: positive phrases like "Very interesting idea!" are excitement, not fear/despair', () => {
  assert.equal(classifyMood('Very interesting idea!').mood, 'excitement_support');
  assert.equal(classifyMood('Interesting idea!').mood, 'excitement_support');
  assert.equal(classifyMood('Great idea!').mood, 'excitement_support');
  assert.equal(classifyMood('Very interesting idea! Scary how good it is.').mood, 'excitement_support');
  assert.equal(classifyMood('Scarily good demo — impressive.').mood, 'excitement_support');
  assert.ok(classifyValence('Very interesting idea!').pos > 0, 'positive valence recognized');

  // Genuine fear still wins when it is the stronger signal
  assert.equal(classifyMood('Very interesting idea! I am shook, doomed and terrified of being replaced.').mood, 'fear_despair');

  const pulse = analyzeSentimentPulse([
    { source: 'hn', kind: 'comment', author: 'a', snippet: 'Very interesting idea!' },
    { source: 'hn', kind: 'comment', author: 'b', snippet: 'Great idea, really interesting work.' },
  ]);
  assert.equal(pulse.dominant_mood, 'excitement_support');
  assert.ok(pulse.distribution.fear_despair === 0);
  assert.ok(pulse.controversy_index < 20);
});
