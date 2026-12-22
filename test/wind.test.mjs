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
  assert.ok(controversial > quiet, 'High comment-to-point ratio should score higher');
  assert.ok(controversial > stale, 'Fresh drama should outrank stale drama');
});

test('compile: Dual Payload (.wind.md + interactive dossier.html with PNG share cards & XSS safety)', () => {
  const sample = {
    slug: 'xss-check',
    title: 'Claim <script>alert(1)</script> vs Reality',
    verdict_badge: 'TEST VERDICT',
    verdict_tone: 'hype',
    tldr_dream: 'Claims 100x speedup',
    tldr_reality: 'Benchmarks show 1.05x',
    roast_verdict: '100x in slides, 1.05x in `pytest`.',
    palette: [{ aspect: 'Speed', tag: 'OVERCLAIM', dream: '100x', reality: '1.05x' }],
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
  assert.match(md, /CONTRADICTION PALETTE/);
  assert.match(md, /GPU driver version not disclosed/);

  const html = compileDossierHtml(sample);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /data-set-mode="dream"/);
  assert.match(html, /data-set-mode="reality"/);
  assert.match(html, /id="png-x-btn"/);
  assert.match(html, /id="png-poster-btn"/);
  assert.match(html, /id="copy-social-btn"/);
  assert.match(html, /id="lang-btn"/);
  assert.match(html, /renderLandscapePng/);
  assert.match(html, /renderPosterPng/);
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
    assert.equal(hRes.headers.get('access-control-allow-origin'), null, 'No wildcard ACAO by default');
    const hJson = await hRes.json();
    assert.equal(hJson.ok, true);
    assert.equal(hJson.service, 'wind-gateway');
    assert.ok(!hJson.sources.includes('local'), 'Gateway must not advertise local provider');

    // Unauthenticated ingest must be rejected
    const unauthRes = await fetch(`http://127.0.0.1:${port}/api/ingest/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.example', text: 'poison' }),
    });
    assert.equal(unauthRes.status, 401);

    // Authenticated ingest with bridge-token succeeds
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
    const postJson = await postRes.json();
    assert.equal(postJson.ok, true);

    const hits = readPassiveFeed({ query: 'debunked' });
    assert.equal(hits.length, 1);

    // Attempt to leak `local` via /api/sweep must be rejected (400)
    const leakRes = await fetch(`http://127.0.0.1:${port}/api/sweep?q=debunked&sources=local`);
    assert.equal(leakRes.status, 400);

    // Attempt SSRF via raw URL query must be rejected (400)
    const ssrfRes = await fetch(`http://127.0.0.1:${port}/api/sweep?q=${encodeURIComponent(`http://127.0.0.1:${port}/health`)}&sources=web`);
    assert.equal(ssrfRes.status, 400);

    // /api/providers lists connectors without `local`
    const provRes = await fetch(`http://127.0.0.1:${port}/api/providers`);
    assert.equal(provRes.status, 200);
    const provJson = await provRes.json();
    assert.ok(provJson.connectors.some((c) => c.name === 'hn' && c.enabled === true));
    assert.ok(!provJson.connectors.some((c) => c.name === 'local'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevHome === undefined) delete process.env.WIND_HOME;
    else process.env.WIND_HOME = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('gateway LRU cache & per-IP rate limiting', async () => {
  // Unit checks for LruCache and RateLimiter
  const lru = new LruCache({ maxEntries: 2, ttlMs: 10_000 });
  lru.set('a', 1);
  lru.set('b', 2);
  assert.equal(lru.get('a'), 1);
  lru.set('c', 3); // evicts 'b'
  assert.equal(lru.get('b'), null);
  assert.equal(lru.get('a'), 1);
  assert.equal(lru.get('c'), 3);

  const rl = new RateLimiter({ maxRequests: 2, windowMs: 60_000 });
  assert.equal(rl.check('1.2.3.4').allowed, true);
  assert.equal(rl.check('1.2.3.4').allowed, true);
  assert.equal(rl.check('1.2.3.4').allowed, false);

  // Live HTTP cache hit/miss + 429 enforcement with mocked sweepImpl
  let calls = 0;
  const server = createGatewayServer({
    rateLimitPerMin: 2,
    cacheTtlMs: 60_000,
    sweepImpl: async (q) => {
      calls += 1;
      return { schema: 'wind.sweep.v1', query: q, items: [] };
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const r1 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-wind-cache'), 'miss');
    assert.equal(calls, 1);

    const r2 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-wind-cache'), 'hit');
    assert.equal(calls, 1, 'Second identical query should serve from LRU cache');

    const r3 = await fetch(`http://127.0.0.1:${port}/api/sweep?q=cachetest&sources=hn`);
    assert.equal(r3.status, 429, 'Third request within 1 min should trigger 429');
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('validateDossier: evidence-lock and anti-slop enforcement', () => {
  const sloppy = {
    slug: 'slop-test',
    title: 'Sloppy Dossier',
    tldr_dream: 'Big claim',
    tldr_reality: 'Some reality',
    roast_verdict: '总的来说，这件事未来可期，it remains to be seen.',
    palette: [{ aspect: 'A', dream: 'X', reality: 'Y' }],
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
  const okRes = validateDossier(clean, { strict: true });
  assert.equal(okRes.ok, true);

  // Strict mode must enforce Chronicle timeline[]
  const noTimeline = { ...clean, timeline: [] };
  const tlRes = validateDossier(noTimeline, { strict: true });
  assert.equal(tlRes.ok, false);
  assert.ok(tlRes.errors.some((e) => e.includes('Chronicle required')));
});

test('web provider parsers: Bing RSS/HTML, Baidu HTML, Chinese pubDate, relevance, direct HTML extract', () => {
  assert.equal(parseBingPubDate('周五, 18 12月 2026 09:06:00 GMT'), '2026-12-18T09:06:00.000Z');

  const rssXml = `<rss><channel>
    <item>
      <title>DeepSeek-R1 成本拆解 - 知乎</title>
      <link>https://www.zhihu.com/question/12345</link>
      <description>知乎热议 DeepSeek-R1 论文成本附注</description>
      <pubDate>周五, 18 12月 2026 11:29:00 GMT</pubDate>
    </item>
  </channel></rss>`;
  const rssItems = parseBingRss(rssXml, 5);
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].source, 'zhihu');
  assert.equal(rssItems[0].signal_role, 'comment_pushback');
  assert.equal(rssItems[0].published_at, '2026-12-18T11:29:00.000Z');
  assert.ok(scoreQueryRelevance(rssItems[0], 'DeepSeek R1') >= 0.5);

  const bingHtml = `<li class="b_algo"><h2><a href="https://example.com/news">Demo Title</a></h2><p>Snippet text阅读更多</p></li>`;
  const bhItems = parseBingHtml(bingHtml, 5);
  assert.equal(bhItems.length, 1);
  assert.equal(bhItems[0].title, 'Demo Title');
  assert.equal(bhItems[0].snippet, 'Snippet text');

  const baiduHtml = `<div class="result c-container" mu="https://www.zhihu.com/question/123"><h3><a href="http://www.baidu.com/link?url=x">DeepSeek R1 - 知乎</a></h3><span>论文原话排除前期研发</span></div>`;
  const bdItems = parseBaiduHtml(baiduHtml, 5);
  assert.equal(bdItems.length, 1);
  assert.equal(bdItems[0].source, 'zhihu');
  assert.equal(bdItems[0].url, 'https://www.zhihu.com/question/123');

  const extracted = extractReadableFromHtml(
    '<html><head><title>Article Title</title></head><body><script>bad()</script><article>' +
      'Real content '.repeat(40) +
      '</article></body></html>',
    'https://example.com'
  );
  assert.equal(extracted.title, 'Article Title');
  assert.ok(!extracted.text.includes('bad()'));
  assert.ok(extracted.text.includes('Real content'));
});

test('MCP JSON-RPC handler & live stdio handshake', async () => {
  const initRes = await handleJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05' },
  });
  assert.equal(initRes.result.serverInfo.name, 'wind-ai');
  assert.equal(initRes.result.serverInfo.version, WIND_VERSION);

  const listRes = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, MCP_TOOLS.length);
  assert.ok(listRes.result.tools.some((t) => t.name === 'wind_hot'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'wind_sweep'));

  // Real child-process stdio test (`wind mcp`)
  const child = spawn(process.execPath, [CLI, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const stdoutPromise = new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('MCP stdio timeout'));
    }, 4000);
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (buf.includes('\n')) {
        clearTimeout(timer);
        child.kill();
        resolve(buf.trim());
      }
    });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }) + '\n');
  const line = await stdoutPromise;
  const parsed = JSON.parse(line);
  assert.equal(parsed.id, 9);
  assert.ok(parsed.result.tools.some((t) => t.name === 'wind_compile'));
});

test('CLI smoke: --version, doctor & strict compile all 3 public showcases', () => {
  const verOut = execFileSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(verOut, WIND_VERSION);

  const doctorOut = execFileSync(process.execPath, [CLI, 'doctor'], { encoding: 'utf8' });
  const doctor = JSON.parse(doctorOut);
  assert.equal(doctor.wind_version, WIND_VERSION);
  assert.ok(doctor.providers.hn.includes('ready'));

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
