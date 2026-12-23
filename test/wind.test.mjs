import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { slugify, parseSinceSeconds, stripHtml, escapeHtml, WIND_VERSION } from '../src/utils.mjs';
import { compileContextPackMarkdown, compileDossierHtml, validateDossier } from '../src/compile.mjs';
import { saveCompiledPack, listPacks, readPackMarkdown } from '../src/packs.mjs';
import { appendPassiveFeed, readPassiveFeed } from '../src/providers/local.mjs';
import {
  parseBingPubDate,
  parseBingRss,
  parseBingHtml,
  parseBaiduHtml,
  extractReadableFromHtml,
  scoreQueryRelevance,
} from '../src/providers/web.mjs';
import { buildArxivQuery, filterArxivRelevance } from '../src/providers/arxiv.mjs';
import { canonicalUrl, scoreSignal, rankAndDedupeSignals } from '../src/sweep.mjs';
import { scoreHnControversy } from '../src/hot.mjs';
import { handleJsonRpcMessage, MCP_TOOLS } from '../src/mcp.mjs';
import { createGatewayServer, getOrCreateBridgeToken, LruCache, RateLimiter } from '../gateway/server.mjs';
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

test('MCP JSON-RPC handler (13 tools) & live stdio handshake', async () => {
  const initRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(initRes.result.serverInfo.version, WIND_VERSION);

  const listRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 13);
  assert.equal(MCP_TOOLS.length, 13);
  for (const required of ['wind_hot', 'wind_feed', 'wind_sweep', 'wind_thread', 'wind_read', 'wind_palette', 'wind_diff', 'wind_ledger', 'wind_watch_once', 'wind_catchup', 'wind_compile']) {
    assert.ok(listRes.result.tools.some((t) => t.name === required), `Missing MCP tool ${required}`);
  }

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
  assert.equal(parsed.result.tools.length, 13);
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
