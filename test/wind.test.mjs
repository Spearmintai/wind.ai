import test from 'node:test';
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
import { buildArxivQuery, filterArxivRelevance } from '../src/providers/arxiv.mjs';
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
import { runReputation, summarizeReputation } from '../src/reputation.mjs';
import {
  runResearch,
  looksLikeEntity,
  installRoutingRule,
  defaultRoutingTargets,
  mcpConfigSnippet,
  ROUTING_START,
  ROUTING_END,
} from '../src/research.mjs';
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

test('MCP JSON-RPC handler (15 tools) & live stdio handshake', async () => {
  const initRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(initRes.result.serverInfo.version, WIND_VERSION);

  const listRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 15);
  assert.equal(MCP_TOOLS.length, 15);
  for (const required of ['wind_research', 'wind_hot', 'wind_feed', 'wind_sweep', 'wind_thread', 'wind_read', 'wind_palette', 'wind_diff', 'wind_ledger', 'wind_whois', 'wind_rep', 'wind_watch_once', 'wind_catchup', 'wind_compile']) {
    assert.ok(listRes.result.tools.some((t) => t.name === required), `Missing MCP tool ${required}`);
  }
  const researchTool = listRes.result.tools.find((t) => t.name === 'wind_research');
  assert.ok(/DEFAULT FIRST CALL/i.test(researchTool.description));
  assert.equal(listRes.result.tools[0].name, 'wind_research');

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
  assert.equal(parsed.result.tools.length, 15);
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

  const calls = { sweep: null, rep: null, whois: null };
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
