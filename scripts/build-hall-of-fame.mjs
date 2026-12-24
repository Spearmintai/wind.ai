// Builds examples/compiled/hall-of-fame.html from scripts/hall-of-fame.manifest.json
// + the compiled dossier JSONs in examples/compiled/. Zero dependencies.
// Usage: node scripts/build-hall-of-fame.mjs [--strict]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const strict = process.argv.includes('--strict');

const manifest = JSON.parse(readFileSync(join(here, 'hall-of-fame.manifest.json'), 'utf8'));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CATS = {
  ai: { en: 'AI & tech', zh: 'AI 科技' },
  money: { en: 'Money & fraud', zh: '资本与造假' },
  cn: { en: 'Chinese internet', zh: '中文互联网' },
  academic: { en: 'Academia', zh: '学术诚信' },
  bonus: { en: 'Analysis case', zh: '分析案例' },
};
const TONES = { fraud: 'tone-fraud', hype: 'tone-hype', caution: 'tone-caution', legit: 'tone-legit' };

const items = [];
const missing = [];
for (const e of manifest.entries) {
  const jsonPath = join(root, 'examples', 'compiled', `${e.slug}.dossier.json`);
  if (!existsSync(jsonPath)) { missing.push(e.slug); continue; }
  const d = JSON.parse(readFileSync(jsonPath, 'utf8'));
  items.push({
    ...e,
    badge: d.verdict_badge || '',
    tone: TONES[d.verdict_tone] || 'tone-caution',
    receipts: Array.isArray(d.receipts) ? d.receipts.length : 0,
    beats: Array.isArray(d.timeline) ? d.timeline.length : 0,
    sources: Array.isArray(d.sources_used) ? d.sources_used.length : 0,
    whois: Array.isArray(d.whois) ? d.whois.length : 0,
    generated: d.generated_at || '',
  });
}
if (missing.length) console.warn(`[hall-of-fame] missing compiled dossiers (${missing.length}): ${missing.join(', ')}`);
if (strict && missing.length) { console.error('[hall-of-fame] --strict: every manifest entry must be compiled.'); process.exit(1); }

const hall = items.filter((x) => !x.bonus);
const bonus = items.filter((x) => x.bonus);
const totals = hall.reduce((a, x) => ({ receipts: a.receipts + x.receipts, beats: a.beats + x.beats, sources: a.sources + x.sources }), { receipts: 0, beats: 0, sources: 0 });
const catCount = hall.reduce((a, x) => { a[x.cat] = (a[x.cat] || 0) + 1; return a; }, {});
const latest = items.map((x) => x.generated).filter(Boolean).sort().pop() || '';
const latestDay = latest.slice(0, 10);
const live = hall.find((x) => x.live);

const pad = (n) => String(n).padStart(2, '0');

const cards = hall.map((x, i) => `
        <a class="card" data-cat="${esc(x.cat)}" href="./${esc(x.slug)}.dossier.html" target="_blank" rel="noopener">
          <div class="c-top">
            <span class="c-no">${pad(i + 1)}</span>
            <span class="c-when">${esc(x.year)}${x.live ? ' · <b>LIVE</b>' : ''}</span>
            <span class="c-cat">${esc(CATS[x.cat]?.en || x.cat)}<span class="zh">${esc(CATS[x.cat]?.zh || x.cat)}</span></span>
          </div>
          <h3><span class="en">${esc(x.en.title)}</span><span class="zh">${esc(x.zh.title)}</span></h3>
          <p><span class="en">${esc(x.en.blurb)}</span><span class="zh">${esc(x.zh.blurb)}</span></p>
          <div class="c-verdict ${x.tone}"><i></i><span>${esc(x.badge)}</span></div>
          <div class="c-foot"><span>${x.receipts} receipts · ${x.beats} beats · ${x.sources} sources</span><span>Open dossier →</span></div>
        </a>`).join('');

const bonusCard = bonus.map((x) => `
      <a class="bonus-card" href="./${esc(x.slug)}.dossier.html" target="_blank" rel="noopener">
        <div class="b-left">
          <div class="c-top"><span class="c-no">BONUS</span><span class="c-when">${esc(x.year)} · NATIVE TIMELINE</span><span class="c-cat">${esc(CATS.bonus.en)}<span class="zh">${esc(CATS.bonus.zh)}</span></span></div>
          <h3><span class="en">${esc(x.en.title)}</span><span class="zh">${esc(x.zh.title)}</span></h3>
          <p><span class="en">${esc(x.en.blurb)}</span><span class="zh">${esc(x.zh.blurb)}</span></p>
          <div class="c-foot"><span>${x.receipts} receipts · ${x.beats} timeline URLs verified · ${x.sources} sources</span><span>Read the case study →</span></div>
        </div>
        <div class="b-right">
          <span class="b-k">WHY IT'S HERE</span>
          <p><span class="en">A growth teardown of a public project, built from public data only — GitHub, X, WeChat, web. Not affiliated with Hypit. Thank you to the Hypit team for building in public.</span><span class="zh">对一个公开项目的增长拆解，只用公开数据——GitHub、X、公众号、Web。与 Hypit 无关联。感谢 Hypit 团队公开构建。</span></p>
        </div>
      </a>`).join('');

const html = `<!DOCTYPE html>
<html lang="en" data-lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wind · The Drama Hall of Fame — ${hall.length} famous dramas, rebuilt as receipt-locked dossiers</title>
<meta name="description" content="From Theranos and FTX to the JEPA saga and 姜萍: ${hall.length} famous internet dramas, rebuilt by Wind as receipt-locked dossiers. ${totals.receipts} verified receipts, ${totals.beats} timeline beats, public data only.">
<meta name="theme-color" content="#ffffff">
<meta property="og:type" content="website">
<meta property="og:title" content="Wind · The Drama Hall of Fame">
<meta property="og:description" content="${hall.length} famous dramas — Theranos, FTX, Luckin, 姜萍, JEPA and more — rebuilt as receipt-locked dossiers. ${totals.receipts} verified receipts. Public data only.">
<meta property="og:url" content="https://spearmintai.github.io/wind.ai/examples/compiled/hall-of-fame.html">
<meta property="og:image" content="https://spearmintai.github.io/wind.ai/assets/og-cover.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Wind · The Drama Hall of Fame">
<meta name="twitter:description" content="${hall.length} famous dramas rebuilt as receipt-locked dossiers — every claim a quote and a verified link.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23ff5a1f'/%3E%3Cpath d='M12 24h26a8 8 0 1 0-8-8M12 32h38a8 8 0 1 1-8 8M12 40h20a7 7 0 1 1-7 7' fill='none' stroke='%23fff' stroke-width='5' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root{
    --bg:#ffffff; --bg-soft:#f6f5f3;
    --ink:#0a0a0a; --ink-2:#2a2825; --muted:#5b5752; --faint:#6f6b66;
    --line:#e9e6e1; --line-2:#d9d4cd;
    --accent:#ff5a1f; --accent-deep:#dd440e; --accent-soft:#fff1ea; --accent-line:#ffc4a8;
    --green:#0a9a5c; --green-soft:#e6f7ee;
    --font:'Hanken Grotesk','Inter',system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;
    --mono:'DM Mono',ui-monospace,'JetBrains Mono',Menlo,Consolas,monospace;
  }
  *,*::before,*::after{box-sizing:border-box}
  html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
  body{margin:0;font-family:var(--font);background:var(--bg);color:var(--ink);font-size:17px;line-height:1.55;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;overflow-x:hidden}
  a{color:inherit}
  button{font:inherit}
  ::selection{background:#ffd2bd}
  html[data-lang="en"] .zh{display:none!important}
  html[data-lang="zh"] .en{display:none!important}
  .wrap{width:min(1160px,calc(100% - 48px));margin-inline:auto}

  /* nav */
  #nav{position:sticky;top:0;z-index:60;background:rgba(255,255,255,.9);backdrop-filter:saturate(1.4) blur(14px);-webkit-backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid var(--line)}
  .nav-in{display:flex;align-items:center;gap:14px;height:64px}
  .logo{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-weight:700;font-size:21px;letter-spacing:-.03em}
  .logo svg{width:26px;height:26px;color:var(--accent)}
  .logo .ver{font:500 10.5px var(--mono);color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:2px 7px;letter-spacing:.02em}
  .nav-sep{color:var(--line-2)}
  .nav-title{font-size:14.5px;font-weight:600;color:#4a4743;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .nav-actions{margin-left:auto;display:flex;align-items:center;gap:8px}
  .lang{background:none;border:1px solid var(--line);border-radius:999px;padding:6px 11px;font:500 12px var(--mono);color:#4a4743;cursor:pointer;white-space:nowrap}
  .lang:hover{border-color:var(--line-2);color:var(--ink)}
  .btn{display:inline-flex;align-items:center;gap:7px;padding:8px 13px;border-radius:10px;border:1px solid var(--line-2);background:#fff;color:var(--ink);font-weight:600;font-size:13.5px;text-decoration:none;white-space:nowrap;transition:background .15s,border-color .15s}
  .btn:hover{background:#faf8f5;border-color:#c9c4bc}
  .btn.dark{background:var(--ink);color:#fff;border-color:var(--ink)}
  .btn.dark:hover{background:#262422}
  .btn .star{color:var(--accent)}

  /* hero */
  .hero{padding:58px 0 8px;text-align:center}
  .eyebrow{display:inline-flex;align-items:center;gap:8px;font:500 12px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#4a4743;background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 14px}
  .eyebrow i{width:7px;height:7px;border-radius:50%;background:var(--accent)}
  .hero h1{font-size:clamp(42px,6.4vw,76px);line-height:1.02;letter-spacing:-.045em;font-weight:700;margin:20px auto 16px;max-width:980px;text-wrap:balance}
  .hero h1 em{font-style:normal;color:var(--accent-deep)}
  .hero .sub{font-size:clamp(17px,1.6vw,20px);line-height:1.5;color:#4f4b46;max-width:760px;margin:0 auto}
  .counters{display:flex;justify-content:center;gap:36px;flex-wrap:wrap;margin:30px 0 0}
  .counters div{text-align:center}
  .counters b{display:block;font-size:30px;font-weight:600;letter-spacing:-.03em;line-height:1.1}
  .counters span{font:500 11px var(--mono);letter-spacing:.08em;color:var(--faint);text-transform:uppercase}

  /* live banner */
  .live-bar{display:flex;align-items:center;gap:14px;margin:30px auto 0;max-width:900px;background:var(--ink);color:#fff;border-radius:18px;padding:14px 18px;text-decoration:none;text-align:left;transition:transform .15s,background .15s}
  .live-bar:hover{background:#1d1c1a;transform:translateY(-2px)}
  .live-dot{flex:none;display:inline-flex;align-items:center;gap:7px;font:500 11px var(--mono);letter-spacing:.1em;color:#ffb38c;white-space:nowrap}
  .live-dot i{width:7px;height:7px;border-radius:50%;background:var(--accent);animation:pulse 1.6s ease-in-out infinite}
  @keyframes pulse{50%{opacity:.25}}
  .live-txt{flex:1;font-size:15px;font-weight:500;line-height:1.45}
  .live-txt b{font-weight:700;color:#ffd9c7}
  .live-go{flex:none;font:500 12px var(--mono);color:#ffb38c;white-space:nowrap}

  /* policy */
  .policy{margin:34px auto 0;max-width:980px;background:var(--bg-soft);border:1px solid var(--line);border-radius:20px;padding:20px 24px;text-align:left}
  .policy h4{margin:0 0 10px;font:500 11px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
  .policy ul{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
  .policy li{font-size:13.5px;line-height:1.5;color:#4a4743}
  .policy li b{display:block;color:var(--ink);font-weight:650;margin-bottom:2px;font-size:13.5px}

  /* filters */
  .filters{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:40px 0 22px}
  .chip{display:inline-flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;border:1px solid var(--line-2);background:#fff;font-weight:600;font-size:13.5px;color:#4a4743;cursor:pointer;transition:all .15s}
  .chip:hover{border-color:#bdb7ae;color:var(--ink)}
  .chip b{font:500 11px var(--mono);color:var(--faint);font-weight:500}
  .chip.active{background:var(--ink);border-color:var(--ink);color:#fff}
  .chip.active b{color:#ffb38c}

  /* grid */
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  .card{position:relative;display:flex;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:20px;padding:20px 20px 16px;text-decoration:none;transition:transform .18s,border-color .18s,box-shadow .18s}
  .card:hover{transform:translateY(-3px);border-color:var(--accent-line);box-shadow:0 24px 44px -32px rgba(150,50,5,.35)}
  .card.hide{display:none}
  .c-top{display:flex;align-items:center;gap:8px;font:500 11px var(--mono);letter-spacing:.05em;color:var(--faint);margin-bottom:12px}
  .c-no{color:var(--ink);font-weight:500}
  .c-when b{color:var(--accent-deep);letter-spacing:.1em}
  .c-cat{margin-left:auto;white-space:nowrap;background:var(--bg-soft);border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:10.5px;color:#4a4743;letter-spacing:.02em}
  .card h3{margin:0 0 8px;font-size:19px;line-height:1.25;letter-spacing:-.02em;font-weight:650;min-height:48px;text-wrap:balance}
  .card p{margin:0 0 14px;font-size:14px;line-height:1.5;color:#4f4b46}
  .c-verdict{display:flex;align-items:flex-start;gap:7px;font-size:12px;line-height:1.45;font-weight:600;margin-top:auto;padding:8px 10px;border-radius:10px;background:var(--tb,#fff4e5);color:var(--tc,#8a4b00)}
  .c-verdict i{flex:none;width:7px;height:7px;border-radius:50%;background:var(--tc,#8a4b00);margin-top:5px}
  .tone-fraud{--tc:#b42318;--tb:#fdecea}
  .tone-hype{--tc:#b54708;--tb:#fff4e5}
  .tone-caution{--tc:#8a5a00;--tb:#fff7d6}
  .tone-legit{--tc:#0a7a48;--tb:#e6f7ee}
  .c-foot{display:flex;justify-content:space-between;gap:10px;font:500 11px var(--mono);color:var(--faint);border-top:1px dashed var(--line);padding-top:11px;margin-top:12px}
  .card:hover .c-foot span:last-child{color:var(--accent-deep)}

  /* bonus */
  .bonus-head{margin:56px 0 14px;text-align:center}
  .bonus-head h2{font-size:clamp(26px,3vw,36px);letter-spacing:-.03em;margin:8px 0 6px;font-weight:700}
  .bonus-head p{color:#4f4b46;margin:0;font-size:15.5px}
  .bonus-card{display:grid;grid-template-columns:1.25fr .75fr;gap:22px;background:var(--accent-soft);border:1px solid var(--accent-line);border-radius:22px;padding:24px 26px;text-decoration:none;transition:transform .18s,box-shadow .18s}
  .bonus-card:hover{transform:translateY(-3px);box-shadow:0 28px 50px -34px rgba(150,50,5,.4)}
  .bonus-card h3{margin:0 0 8px;font-size:23px;line-height:1.22;letter-spacing:-.025em;font-weight:650;text-wrap:balance}
  .bonus-card p{margin:0 0 14px;font-size:14.5px;line-height:1.5;color:#4f4b46}
  .bonus-card .c-foot{border-top-color:var(--accent-line)}
  .b-right{border-left:1px solid var(--accent-line);padding-left:22px;display:flex;flex-direction:column;justify-content:center}
  .b-k{font:500 10.5px var(--mono);letter-spacing:.1em;color:var(--accent-deep);margin-bottom:8px}
  .b-right p{font-size:14px;margin:0}

  /* footer */
  footer{border-top:1px solid var(--line);margin-top:70px;padding:26px 0 40px}
  .foot{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;font-size:13.5px;color:var(--faint)}
  .foot a{color:#4a4743;text-decoration:none;border-bottom:1px solid var(--line-2)}
  .foot a:hover{color:var(--accent-deep);border-bottom-color:var(--accent-deep)}
  .foot-mono{font:500 11.5px var(--mono)}

  @media (max-width:980px){
    .grid{grid-template-columns:repeat(2,1fr)}
    .policy ul{grid-template-columns:repeat(2,1fr)}
    .bonus-card{grid-template-columns:1fr}
    .b-right{border-left:0;border-top:1px solid var(--accent-line);padding:16px 0 0}
  }
  @media (max-width:640px){
    .wrap{width:calc(100% - 32px)}
    .nav-title,.nav-sep{display:none}
    .hero{padding-top:38px}
    .counters{gap:22px}
    .counters b{font-size:24px}
    .live-bar{flex-wrap:wrap;gap:8px}
    .live-go{margin-left:auto}
    .policy{padding:16px}
    .policy ul{grid-template-columns:1fr;gap:12px}
    .grid{grid-template-columns:1fr}
    .card h3{min-height:0}
    .bonus-card{padding:18px}
  }
</style>
</head>
<body>

<nav id="nav">
  <div class="wrap nav-in">
    <a class="logo" href="../../index.html" aria-label="Wind.ai home">
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M12 24h26a8 8 0 1 0-8-8M12 32h38a8 8 0 1 1-8 8M12 40h20a7 7 0 1 1-7 7" stroke="currentColor" stroke-width="6" stroke-linecap="round"/></svg>
      <span>wind</span><span class="ver">v2.4</span>
    </a>
    <span class="nav-sep">/</span>
    <span class="nav-title"><span class="en">Drama Hall of Fame</span><span class="zh">吃瓜名人堂</span></span>
    <div class="nav-actions">
      <button class="lang" id="lang-toggle" type="button">中文</button>
      <a class="btn" href="../../index.html"><span class="en">← Home</span><span class="zh">← 回首页</span></a>
      <a class="btn dark" href="https://github.com/Spearmintai/wind.ai" target="_blank" rel="noopener noreferrer"><span class="star">★</span> <span class="en">Star</span><span class="zh">点 Star</span></a>
    </div>
  </div>
</nav>

<main>
  <section class="hero">
    <div class="wrap">
      <div class="eyebrow"><i></i><span class="en">Wind · Hall of Fame · ${hall.length} dossiers · updated ${esc(latestDay)}</span><span class="zh">Wind · 吃瓜名人堂 · ${hall.length} 份锤包 · ${esc(latestDay)} 更新</span></div>
      <h1><span class="en">The <em>Drama</em> Hall of Fame.</span><span class="zh"><em>吃瓜</em>名人堂。</span></h1>
      <p class="sub"><span class="en">${hall.length} famous internet dramas — from Theranos to the JEPA saga — rebuilt by Wind as receipt-locked dossiers. Not hot takes: every claim is a timeline beat, a quote, and a link that was verified before it shipped.</span><span class="zh">${hall.length} 个历史上特别有名的瓜——从 Theranos 到 JEPA 哥——被 Wind 重做成带收据的锤包。不是爽文：每一句话都有时间线、原话和一条发布前校验过的链接。</span></p>
      <div class="counters">
        <div><b>${hall.length}</b><span><span class="en">dossiers</span><span class="zh">份锤包</span></span></div>
        <div><b>${totals.receipts}</b><span><span class="en">receipts verified</span><span class="zh">条校验收据</span></span></div>
        <div><b>${totals.beats}</b><span><span class="en">timeline beats</span><span class="zh">条时间线</span></span></div>
        <div><b>${totals.sources}</b><span><span class="en">sources used</span><span class="zh">个信源</span></span></div>
      </div>
      ${live ? `<a class="live-bar" href="./${esc(live.slug)}.dossier.html" target="_blank" rel="noopener">
        <span class="live-dot"><i></i>LIVE · ${esc(latestDay)}</span>
        <span class="live-txt"><span class="en"><b>Today's update — JEPA has open-sourced INTACT-Zero.</b> A ~12M-view claim, then 61 files, 17 videos, zero code, zero weights. Here's what was actually shipped.</span><span class="zh"><b>今日更新：JEPA 哥开源了 INTACT-Zero。</b>「指导下啥水平？」一条 ~1200 万浏览的宣称，然后 61 个文件、17 段视频、0 行代码、0 个权重。他到底交出了什么？</span></span>
        <span class="live-go"><span class="en">Open the live check →</span><span class="zh">打开现状核查 →</span></span>
      </a>` : ''}

      <div class="policy">
        <h4><span class="en">How we treat subjects</span><span class="zh">我们怎么对待「瓜里的主角」</span></h4>
        <ul>
          <li><b><span class="en">Public data only</span><span class="zh">只看公开数据</span></b><span class="en">Every claim is tied to a public URL that was checked before this page shipped.</span><span class="zh">每句话都对应一条公开 URL，发布前逐条校验。</span></li>
          <li><b><span class="en">Independent analysis</span><span class="zh">独立分析</span></b><span class="en">Not affiliated with any subject; nobody paid for a placement; no private material.</span><span class="zh">与任何当事方无关联；没有付费内容；不使用非公开材料。</span></li>
          <li><b><span class="en">Right of reply</span><span class="zh">当事方异议</span></b><span class="en">If you are a subject and something is wrong, open an issue or PR — corrections ship with a changelog.</span><span class="zh">如果你是当事方且内容有误，欢迎提 issue 或 PR——更正会附 changelog。</span></li>
          <li><b><span class="en">Thanks, builders</span><span class="zh">感谢公开构建的人</span></b><span class="en">Growth case studies are written in appreciation of teams that build in public.</span><span class="zh">爆火拆解写给愿意公开构建的团队，是致谢，不是拉踩。</span></li>
        </ul>
      </div>

      <div class="filters" role="tablist" aria-label="Filter dossiers by category">
        <button class="chip active" data-filter="all" type="button"><span class="en">All</span><span class="zh">全部</span> <b>${hall.length}</b></button>
        ${Object.keys(CATS).filter((c) => catCount[c]).map((c) => `<button class="chip" data-filter="${c}" type="button"><span class="en">${esc(CATS[c].en)}</span><span class="zh">${esc(CATS[c].zh)}</span> <b>${catCount[c]}</b></button>`).join('\n        ')}
      </div>
    </div>
  </section>

  <section class="wrap" aria-label="Dossiers">
    <div class="grid" id="grid">${cards}
    </div>
${bonus.length ? `
    <div class="bonus-head">
      <div class="eyebrow"><i></i><span class="en">Not a drama · an analysis case</span><span class="zh">不是瓜 · 是一份分析案例</span></div>
      <h2><span class="en">How did they go viral?</span><span class="zh">分析别人怎么火的</span></h2>
      <p><span class="en">A bonus dossier: how a public project grew — and a thank-you to the team that built it in public.</span><span class="zh">附赠一份：一个公开项目是怎么火起来的——顺便谢谢愿意公开构建的团队。</span></p>
    </div>${bonusCard}` : ''}
  </section>

  <footer>
    <div class="wrap foot">
      <span><span class="en">Every dossier is compiled by <code>wind compile --strict</code> from <code>examples/*.json</code> — receipts re-checked at build time.</span><span class="zh">每份锤包都由 <code>wind compile --strict</code> 从仓库内置 <code>examples/*.json</code> 编译生成，收据在构建时重新校验。</span></span>
      <span class="foot-mono"><a href="../../index.html">wind.ai</a> · <a href="https://github.com/Spearmintai/wind.ai" target="_blank" rel="noopener noreferrer">GitHub ↗</a> · Apache-2.0</span>
    </div>
  </footer>
</main>

<script>
(() => {
  const html = document.documentElement;
  const langBtn = document.getElementById('lang-toggle');
  langBtn.addEventListener('click', () => {
    const next = html.getAttribute('data-lang') === 'en' ? 'zh' : 'en';
    html.setAttribute('data-lang', next);
    html.setAttribute('lang', next === 'zh' ? 'zh-CN' : 'en');
    langBtn.textContent = next === 'zh' ? 'EN' : '中文';
  });
  const chips = document.querySelectorAll('.chip');
  const cards = document.querySelectorAll('#grid .card');
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const f = chip.dataset.filter;
      chips.forEach((c) => c.classList.toggle('active', c === chip));
      cards.forEach((card) => card.classList.toggle('hide', !(f === 'all' || card.dataset.cat === f)));
    });
  });
})();
</script>
</body>
</html>
`;

const out = join(root, 'examples', 'compiled', 'hall-of-fame.html');
writeFileSync(out, html);
console.log(`ok hall-of-fame.html · ${hall.length} dossiers${bonus.length ? ' + 1 bonus' : ''} · ${totals.receipts} receipts · ${totals.beats} beats · ${totals.sources} sources${missing.length ? ` · missing ${missing.length}` : ''}`);
