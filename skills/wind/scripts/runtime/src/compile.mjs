/**
 * Dual-Payload Compiler — v0 Prototype of Chronos:
 *   Payload A: Self-Optimal AI Context Pack (.wind.md) — ultra-dense, zero-fluff,
 *              designed to be mounted straight into Claude Code / Codex / Cursor / Gemini CLI.
 *   Payload B: Human Shareable "Hammer Pack / 锤锤包" (dossier.html) — single-file,
 *              zero-dependency interactive editorial HTML featuring:
 *                • Dream vs. Reality / Split Mode Toggle (梦境 / 现实 / 对照) + Key `D`
 *                • EN / 中 Bilingual UI Toggle
 *                • 1-Click `<canvas>` PNG Share Card:
 *                    - Landscape 1200×630 (X / GitHub / Twitter)
 *                    - Vertical Poster 900×1400 (WeChat Groups & Xiaohongshu)
 *                • 1-Click Copy for X / WeChat & Copy AI Context Pack (.wind.md)
 *                • Side-by-side Palette Diff (调色盘), Escalation Timeline, Whois Cards, Primary Receipts
 */

import { escapeHtml } from './utils.mjs';
import { extractTimelineUrls } from './timeline.mjs';

/**
 * Normalize & validate a Dossier JSON payload (fills sensible defaults if partial).
 */
export function normalizeDossier(raw = {}) {
  const now = new Date().toISOString();
  let generatedAt = now;
  if (typeof raw.generated_at === 'string' && raw.generated_at.trim()) {
    generatedAt = raw.generated_at.trim();
  } else if (typeof raw.generated_at === 'number') {
    const d = new Date(raw.generated_at < 1e12 ? raw.generated_at * 1000 : raw.generated_at);
    if (!Number.isNaN(d.getTime())) generatedAt = d.toISOString();
  }
  const tldrNarrative = raw.tldr_narrative || raw.tldr_dream || '';
  const tldrFacts = raw.tldr_facts || raw.tldr_reality || '';
  return {
    schema: raw.schema || 'wind.dossier.v1',
    slug: raw.slug || 'untitled-case',
    title: raw.title || 'Untitled Wind Dossier',
    subtitle: raw.subtitle || '',
    category: raw.category || 'LIVE INTEL',
    generated_at: generatedAt,
    verdict_badge: raw.verdict_badge || 'UNDER EXAMINATION',
    verdict_tone: raw.verdict_tone || 'caution', // 'fraud' | 'hype' | 'caution' | 'legit'
    confidence: raw.confidence || 'HIGH',
    roast_verdict: raw.roast_verdict || '',
    tldr_narrative: tldrNarrative,
    tldr_facts: tldrFacts,
    tldr_dream: tldrNarrative,
    tldr_reality: tldrFacts,
    stats: Array.isArray(raw.stats) ? raw.stats : [],
    palette: Array.isArray(raw.palette) ? raw.palette : [],
    timeline: Array.isArray(raw.timeline) ? raw.timeline : [],
    // Native timeline payload (`wind timeline` output, schema wind.timeline.v1). When supplied,
    // --strict verifies every timeline beat's url / quote.url / receipts against its signals.
    timeline_source: raw.timeline_source && typeof raw.timeline_source === 'object'
      ? raw.timeline_source
      : (raw.native_timeline && typeof raw.native_timeline === 'object' ? raw.native_timeline : null),
    whois: Array.isArray(raw.whois) ? raw.whois : [],
    receipts: Array.isArray(raw.receipts) ? raw.receipts : [],
    // Optional explicit sweep evidence set: URLs returned by `wind sweep` that the dossier was built from.
    // `--strict` verifies every receipt URL exists in this set (or the caller-supplied sweepUrls / World Ledger).
    sweep_urls: Array.isArray(raw.sweep_urls) ? raw.sweep_urls : (Array.isArray(raw.evidence_urls) ? raw.evidence_urls : []),
    open_unknowns: Array.isArray(raw.open_unknowns) ? raw.open_unknowns : [],
    sources_used: Array.isArray(raw.sources_used) ? raw.sources_used : [],
  };
}

/**
 * Normalize a URL for receipt ↔ sweep-result comparison:
 * lowercase host, drop protocol / www., drop hash + tracking params, drop trailing slash.
 */
export function normalizeReceiptUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    u.hash = '';
    let host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'twitter.com' || host === 'mobile.twitter.com') host = 'x.com';
    if (host === 'youtu.be') { /* keep short links as-is; exact match only */ }
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid|ref|ref_src|s|t|spm|from|source)$/i.test(k)) u.searchParams.delete(k);
    }
    const qs = u.searchParams.toString();
    return `${host}${u.pathname.replace(/\/+$/, '')}${qs ? `?${qs}` : ''}`.toLowerCase();
  } catch {
    return s.toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
  }
}

/**
 * Extract every URL from a `wind sweep` JSON payload (items[].url, discussion_url,
 * deep thread URLs) so `wind compile --strict --sweep sweep.json` can verify receipts.
 */
export function extractSweepUrls(sweepPayload) {
  const urls = [];
  const push = (u) => { if (typeof u === 'string' && /^https?:\/\//i.test(u)) urls.push(u); };
  const data = sweepPayload && typeof sweepPayload === 'object' ? sweepPayload : {};
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    push(it.url);
    push(it.discussion_url);
    if (Array.isArray(it.receipts)) it.receipts.forEach(push);
  }
  for (const key of ['deep_threads', 'deep_pages']) {
    for (const t of Array.isArray(data[key]) ? data[key] : []) {
      if (t && typeof t === 'object') { push(t.url); push(t.discussion_url); }
    }
  }
  for (const s of Array.isArray(data.signals) ? data.signals : []) {
    if (s && typeof s === 'object') { push(s.url); push(s.discussion_url); }
  }
  return urls;
}

/**
 * Verify every cited receipt URL exists in the sweep result set.
 * Returns { allowed_count, checked, verified, unverified: [url], skipped }.
 */
export function verifyReceiptUrls(receipts, sweepUrls) {
  const allowed = new Set((Array.isArray(sweepUrls) ? sweepUrls : []).map(normalizeReceiptUrl).filter(Boolean));
  const urlReceipts = (Array.isArray(receipts) ? receipts : []).filter((r) => r && typeof r.url === 'string' && r.url.trim());
  if (allowed.size === 0) {
    return { allowed_count: 0, checked: urlReceipts.length, verified: 0, unverified: [], skipped: true };
  }
  const unverified = [];
  let verified = 0;
  for (const r of urlReceipts) {
    if (allowed.has(normalizeReceiptUrl(r.url))) verified += 1;
    else unverified.push(r.url);
  }
  return { allowed_count: allowed.size, checked: urlReceipts.length, verified, unverified, skipped: false };
}

/**
 * Validate a dossier against Wind's evidence-lock rules.
 * In strict mode, rejects dossiers with unverified claims or thin/unsourced roasts,
 * AND verifies that every cited receipt URL exists in the sweep result set
 * (`sweepUrls` option, or `dossier.sweep_urls` / `evidence_urls`).
 */
export function validateDossier(dossierInput, { strict = false, sweepUrls = null } = {}) {
  const d = normalizeDossier(dossierInput);
  const errors = [];
  const warnings = [];

  if (!d.title || d.title === 'Untitled Wind Dossier') errors.push('Missing title');
  if (!d.tldr_narrative) warnings.push('Missing tldr_narrative (media/public sentiment view)');
  if (!d.tldr_facts) errors.push('Missing tldr_facts (verified factual ground truth)');
  if (d.timeline.length === 0) {
    (strict ? errors : warnings).push('Chronicle required: timeline[] must contain chronological beats');
  }
  if (d.palette.length === 0 && d.timeline.length === 0) {
    errors.push('Dossier needs at least one palette row or timeline beat');
  }
  if (d.receipts.length === 0) {
    (strict ? errors : warnings).push('No primary receipts anchored in receipts[]');
  }
  if (d.roast_verdict && d.receipts.length < 1) {
    errors.push('Evidence-lock violation: roast_verdict requires at least 1 anchored receipt');
  }
  if (d.open_unknowns.length === 0) {
    (strict ? errors : warnings).push('Missing open_unknowns[] (explicit epistemic boundary required)');
  }

  // Anti-slop detector (banned RLHF hedging phrases)
  const slopPatterns = [
    /it remains to be seen/i,
    /only time will tell/i,
    /both sides (?:have merit|raise valid)/i,
    /in today's fast-paced world/i,
    /总的来说|值得一提的是|拭目以待|未来可期|双刃剑/,
  ];
  for (const pat of slopPatterns) {
    if (pat.test(d.roast_verdict || '')) {
      (strict ? errors : warnings).push(`Roast contains banned RLHF slop phrase matching ${pat}`);
    }
  }

  // Strict receipt verification: every cited receipt URL must exist in the sweep result set.
  let receipt_verification = null;
  if (strict && d.receipts.length > 0) {
    const allowedUrls = Array.isArray(sweepUrls) && sweepUrls.length > 0 ? sweepUrls : d.sweep_urls;
    if (!allowedUrls || allowedUrls.length === 0) {
      warnings.push('Receipt URL verification skipped: no sweep result set supplied (pass sweepUrls / dossier.sweep_urls / --sweep <sweep.json>, or run a sweep so the World Ledger has evidence)');
    } else {
      receipt_verification = verifyReceiptUrls(d.receipts, allowedUrls);
      for (const u of receipt_verification.unverified) {
        errors.push(`Unverified receipt URL (not found in sweep results): ${u}`);
      }
    }
  }

  // Strict native-timeline verification: when a `wind.timeline.v1` payload is attached, every URL
  // cited by a timeline beat (url / quote.url / receipts[]) must exist inside that native timeline.
  let timeline_verification = null;
  if (strict && d.timeline.length > 0 && d.timeline_source) {
    const allowed = new Set(extractTimelineUrls(d.timeline_source).map(normalizeReceiptUrl).filter(Boolean));
    if (allowed.size === 0) {
      warnings.push('Timeline URL verification skipped: timeline_source contains no URLs');
    } else {
      let checked = 0;
      let verified = 0;
      const unverified = [];
      for (const ev of d.timeline) {
        if (!ev || typeof ev !== 'object') continue;
        const urls = [];
        if (typeof ev.url === 'string') urls.push(ev.url);
        if (ev.quote && typeof ev.quote === 'object' && typeof ev.quote.url === 'string') urls.push(ev.quote.url);
        for (const u of Array.isArray(ev.receipts) ? ev.receipts : []) if (typeof u === 'string') urls.push(u);
        for (const u of urls) {
          if (!/^https?:\/\//i.test(u)) continue;
          checked += 1;
          if (allowed.has(normalizeReceiptUrl(u))) verified += 1;
          else unverified.push(u);
        }
      }
      const uniqueUnverified = [...new Set(unverified)];
      timeline_verification = { allowed_count: allowed.size, checked, verified, unverified: uniqueUnverified, skipped: false };
      for (const u of uniqueUnverified) {
        errors.push(`Unverified timeline URL (not found in native timeline): ${u}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings, dossier: d, receipt_verification, timeline_verification };
}

/**
 * Compile Payload A: Ultra-dense AI Context Pack (.wind.md)
 * Built for downstream LLMs to ingest with minimum tokens and zero ambiguity.
 */
export function compileContextPackMarkdown(dossierInput) {
  const d = normalizeDossier(dossierInput);
  const lines = [];

  lines.push(`---`);
  lines.push(`schema: wind.context-pack.v1`);
  lines.push(`slug: ${d.slug}`);
  lines.push(`generated_at: ${d.generated_at}`);
  lines.push(`verdict: ${d.verdict_badge}`);
  lines.push(`confidence: ${d.confidence}`);
  lines.push(`sources: [${d.sources_used.join(', ')}]`);
  lines.push(`---`);
  lines.push(``);
  lines.push(`# WIND CONTEXT PACK :: ${d.title}`);
  if (d.subtitle) lines.push(`> ${d.subtitle}`);
  lines.push(``);

  lines.push(`## 1. FACTUAL REALITY vs. PUBLIC NARRATIVE (事实像 vs. 风向/媒体向)`);
  lines.push(`- **FACTS (事实像 — What Actually Happened):** ${d.tldr_facts || 'N/A'}`);
  lines.push(`- **NARRATIVE / SENTIMENT (风向/媒体向 — Mainstream Framing & Mood):** ${d.tldr_narrative || 'N/A'}`);
  if (d.roast_verdict) {
    lines.push(`- **BOTTOM LINE:** ${d.roast_verdict}`);
  }
  lines.push(``);

  if (d.timeline.length > 0) {
    lines.push(`## 2. VERIFIED CHRONICLE (编年史时间线)`);
    if (d.timeline_source) {
      lines.push(`> Native timeline attached (${d.timeline_source.schema || 'wind.timeline.v1'}${d.timeline_source.since ? ` · ${d.timeline_source.since}` : ''}): each beat reconstructs the scene at that time (mood, voices, quote, receipts).`);
    }
    for (const ev of d.timeline) {
      const src = ev.source ? ` [${ev.source}]` : '';
      const act = ev.actor ? ` **${ev.actor}**:` : '';
      lines.push(`- \`${ev.time || '?'}\`${src}${act} ${ev.event || ''}${ev.note ? ` — _${ev.note}_` : ''}`);
      const scene = [];
      if (ev.mood_label || ev.mood) {
        const label = ev.mood_label || ev.mood;
        scene.push(`风向 ${label}${typeof ev.controversy_index === 'number' ? ` (争议 ${ev.controversy_index}/100)` : ''}`);
      }
      if (Array.isArray(ev.voices) && ev.voices.length) scene.push(`Voices: ${ev.voices.slice(0, 4).join(', ')}`);
      if (scene.length) lines.push(`  - Scene: ${scene.join(' · ')}`);
      const quote = ev.quote ? (typeof ev.quote === 'string' ? { text: ev.quote } : ev.quote) : null;
      if (quote && quote.text) {
        const qtext = String(quote.text).slice(0, 240);
        lines.push(`  - Quote: "${qtext}"${quote.author ? ` — ${quote.author}` : ''}${quote.url ? ` (${quote.url})` : ''}`);
      }
      if (ev.url) lines.push(`  - Link: ${ev.url}`);
    }
    lines.push(``);
  }

  if (d.stats.length > 0) {
    lines.push(`## 3. KEY METRICS`);
    for (const s of d.stats) {
      lines.push(`- **${s.label}:** ${s.value}${s.delta ? ` (${s.delta})` : ''}`);
    }
    lines.push(``);
  }

  if (d.palette.length > 0) {
    lines.push(`## 4. CONTRADICTION PALETTE (风向/宣称 <-> 事实/实锤)`);
    lines.push(`| Aspect | Narrative / Media (风向/媒体向) | Facts / Receipts (事实像) | Verdict |`);
    lines.push(`| --- | --- | --- | --- |`);
    for (const row of d.palette) {
      const esc = (v) => String(v || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(`| ${esc(row.aspect)} | ${esc(row.narrative || row.dream)} | ${esc(row.facts || row.reality)} | ${esc(row.tag || '')} |`);
    }
    lines.push(``);
  }

  if (d.whois.length > 0) {
    lines.push(`## 5. ENTITY GRAPH (WHOIS)`);
    for (const w of d.whois) {
      lines.push(`- **${w.name}** (${w.role || 'Entity'}): ${w.summary || ''}`);
      if (Array.isArray(w.signals) && w.signals.length > 0) {
        lines.push(`  - Signals: ${w.signals.join(' | ')}`);
      }
    }
    lines.push(``);
  }

  if (d.receipts.length > 0) {
    lines.push(`## 6. HARD RECEIPTS (PRIMARY ANCHORS)`);
    for (const r of d.receipts) {
      const cite = r.url ? `[${r.title || r.url}](${r.url})` : (r.title || 'Receipt');
      lines.push(`- **[${r.source || 'web'}]** ${cite}${r.quote ? ` — "${r.quote}"` : ''}`);
    }
    lines.push(``);
  }

  if (d.open_unknowns.length > 0) {
    lines.push(`## 7. OPEN UNKNOWNS (DO NOT HALLUCINATE)`);
    for (const u of d.open_unknowns) {
      lines.push(`- ${u}`);
    }
    lines.push(``);
  }

  lines.push(`<!-- Mounted via Wind.ai (https://wind.ai) · Bridge the cutoff gap. -->`);
  return lines.join('\n');
}

function isSafeHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Compile Payload B: Single-file interactive Dream-vs-Reality Dossier HTML ("锤锤包").
 * Zero external CDN dependencies — works 100% offline, instant open in browser,
 * includes 1-click `<canvas>` PNG Share Cards (1200×630 X card + 900×1400 WeChat/XHS poster).
 */
export function compileDossierHtml(dossierInput) {
  const d = normalizeDossier(dossierInput);

  const toneMap = {
    fraud: { accent: '#ff3b5c', bg: 'rgba(255,59,92,0.14)', border: 'rgba(255,59,92,0.45)' },
    hype: { accent: '#ff8a2b', bg: 'rgba(255,138,43,0.14)', border: 'rgba(255,138,43,0.45)' },
    caution: { accent: '#f5c542', bg: 'rgba(245,197,66,0.14)', border: 'rgba(245,197,66,0.45)' },
    legit: { accent: '#2ee59d', bg: 'rgba(46,229,157,0.14)', border: 'rgba(46,229,157,0.45)' },
  };
  const tone = toneMap[d.verdict_tone] || toneMap.caution;
  const hasCjkTitle = /[\u4e00-\u9fff]/.test(d.title + d.roast_verdict);
  const defaultLang = hasCjkTitle ? 'zh' : 'en';

  const statsHtml = d.stats.map((s) => `
    <div class="stat-card">
      <div class="stat-label">${escapeHtml(s.label)}</div>
      <div class="stat-value">${escapeHtml(s.value)}</div>
      ${s.delta ? `<div class="stat-delta">${escapeHtml(s.delta)}</div>` : ''}
    </div>
  `).join('');

  const paletteHtml = d.palette.map((row, idx) => `
    <div class="palette-row" data-idx="${idx}">
      <div class="palette-head">
        <span class="palette-aspect">${escapeHtml(row.aspect || `Item #${idx + 1}`)}</span>
        ${row.tag ? `<span class="palette-tag">${escapeHtml(row.tag)}</span>` : ''}
      </div>
      <div class="palette-grid">
        <div class="palette-col dream-col">
          <div class="col-eyebrow"><span class="l-zh">风向 · 媒体与舆论怎么说</span><span class="l-en">NARRATIVE · MEDIA &amp; SENTIMENT</span></div>
          <div class="col-body">${escapeHtml(row.narrative || row.dream)}</div>
          ${row.dream_ref || row.narrative_ref ? `<div class="col-ref">${escapeHtml(row.narrative_ref || row.dream_ref)}</div>` : ''}
        </div>
        <div class="palette-col reality-col">
          <div class="col-eyebrow"><span class="l-zh">事实像 · 实际发生了什么</span><span class="l-en">FACTS · VERIFIED RECEIPTS</span></div>
          <div class="col-body">${escapeHtml(row.facts || row.reality)}</div>
          ${row.reality_ref || row.facts_ref ? `<div class="col-ref">${escapeHtml(row.facts_ref || row.reality_ref)}</div>` : ''}
        </div>
      </div>
    </div>
  `).join('');

  const timelineHtml = d.timeline.map((ev) => {
    const quote = ev.quote ? (typeof ev.quote === 'string' ? { text: ev.quote } : ev.quote) : null;
    const moodText = ev.mood_label || ev.mood || '';
    return `
    <div class="tl-item">
      <div class="tl-time">${escapeHtml(ev.time || '')}</div>
      <div class="tl-dot"></div>
      <div class="tl-card">
        <div class="tl-meta">
          ${ev.actor ? `<span class="tl-actor">${escapeHtml(ev.actor)}</span>` : ''}
          ${ev.source ? `<span class="tl-src">${escapeHtml(ev.source)}</span>` : ''}
          ${moodText ? `<span class="tl-mood">${escapeHtml(moodText)}${typeof ev.controversy_index === 'number' ? ` · 争议 ${escapeHtml(String(ev.controversy_index))}/100` : ''}</span>` : ''}
        </div>
        <div class="tl-event">${escapeHtml(ev.event)}</div>
        ${ev.note ? `<div class="tl-note">${escapeHtml(ev.note)}</div>` : ''}
        ${quote && quote.text ? `<div class="tl-quote">“${escapeHtml(String(quote.text).slice(0, 260))}”${quote.author ? ` — ${escapeHtml(quote.author)}` : ''}${isSafeHttpUrl(quote.url) ? ` <a href="${escapeHtml(quote.url)}" target="_blank" rel="noopener">↗</a>` : ''}</div>` : ''}
        ${Array.isArray(ev.voices) && ev.voices.length ? `<div class="tl-voices">Voices: ${escapeHtml(ev.voices.slice(0, 4).join(' · '))}</div>` : ''}
        ${isSafeHttpUrl(ev.url) ? `<div class="tl-link"><a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener">${escapeHtml(ev.url)}</a></div>` : ''}
      </div>
    </div>
  `;
  }).join('');

  const whoisHtml = d.whois.map((w) => `
    <div class="whois-card">
      <div class="whois-top">
        <div>
          <div class="whois-name">${escapeHtml(w.name)}</div>
          <div class="whois-role">${escapeHtml(w.role || '')}</div>
        </div>
        ${w.handle ? `<span class="whois-handle">${escapeHtml(w.handle)}</span>` : ''}
      </div>
      <div class="whois-summary">${escapeHtml(w.summary)}</div>
      ${Array.isArray(w.signals) && w.signals.length ? `
        <div class="whois-signals">
          ${w.signals.map((sig) => `<span class="sig-chip">${escapeHtml(sig)}</span>`).join('')}
        </div>
      ` : ''}
    </div>
  `).join('');

  const receiptsHtml = d.receipts.map((r) => `
    <div class="receipt-item">
      <span class="receipt-src">${escapeHtml(r.source || 'SRC')}</span>
      <div class="receipt-body">
        ${isSafeHttpUrl(r.url)
          ? `<a class="receipt-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title || r.url)}</a>`
          : `<span class="receipt-link">${escapeHtml(r.title || r.url || 'Evidence')}</span>`}
        ${r.quote ? `<div class="receipt-quote">“${escapeHtml(r.quote)}”</div>` : ''}
      </div>
    </div>
  `).join('');

  const unknownsHtml = d.open_unknowns.map((u) => `<li>${escapeHtml(u)}</li>`).join('');

  const packMarkdown = compileContextPackMarkdown(d);
  const embeddedData = safeJsonForScript({
    dossier: d,
    accent: tone.accent,
    packMarkdown,
  });

  return `<!DOCTYPE html>
<html lang="${defaultLang === 'zh' ? 'zh-CN' : 'en'}" data-mode="reality" data-theme="dark" data-lang="${defaultLang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none';" />
<title>WIND DOSSIER · ${escapeHtml(d.title)}</title>
<style>
  :root {
    --bg: #090a0f;
    --bg-elev: #11131c;
    --bg-card: #151824;
    --border: rgba(255, 255, 255, 0.09);
    --text: #eef1f7;
    --muted: #939bb0;
    --accent: ${tone.accent};
    --accent-bg: ${tone.bg};
    --accent-border: ${tone.border};
    --dream: #a78bfa;
    --dream-bg: rgba(167, 139, 250, 0.13);
    --reality: #38bdf8;
    --reality-bg: rgba(56, 189, 248, 0.10);
    --gold: #f5c542;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  }
  html[data-theme="light"] {
    --bg: #f6f7fb;
    --bg-elev: #ffffff;
    --bg-card: #ffffff;
    --border: rgba(15, 23, 42, 0.10);
    --text: #0f172a;
    --muted: #475569;
    --dream-bg: rgba(124, 58, 237, 0.07);
    --reality-bg: rgba(2, 132, 199, 0.07);
  }
  html[data-lang="zh"] .l-en { display: none; }
  html[data-lang="en"] .l-zh { display: none; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.62;
    -webkit-font-smoothing: antialiased;
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 50;
    backdrop-filter: blur(14px);
    background: color-mix(in srgb, var(--bg) 84%, transparent);
    border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1100px;
    margin: 0 auto;
    padding: 10px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .brand strong { color: var(--text); font-weight: 700; }
  .brand-dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 12px var(--accent);
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .mode-switch {
    display: inline-flex;
    background: var(--bg-elev);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 3px;
  }
  .mode-btn {
    border: 0;
    background: transparent;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .mode-btn.active[data-set-mode="dream"] { background: var(--dream); color: #0b0714; }
  .mode-btn.active[data-set-mode="reality"] { background: var(--accent); color: #0b0a0d; }
  .mode-btn.active[data-set-mode="split"] { background: var(--text); color: var(--bg); }
  .action-btn {
    border: 1px solid var(--border);
    background: var(--bg-elev);
    color: var(--text);
    font-family: var(--mono);
    font-size: 11px;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
    transition: border-color 0.15s ease, transform 0.12s ease;
  }
  .action-btn:hover { border-color: var(--accent); }
  .action-btn.primary {
    background: var(--accent-bg);
    border-color: var(--accent-border);
    color: var(--accent);
    font-weight: 700;
  }
  .kbd-hint {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    padding: 2px 6px;
    border: 1px solid var(--border);
    border-radius: 5px;
  }
  .wrap {
    max-width: 1100px;
    margin: 0 auto;
    padding: 30px 20px 80px;
  }
  .hero {
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 28px 30px;
    background: radial-gradient(120% 100% at 100% 0%, var(--accent-bg), transparent 55%), var(--bg-elev);
    margin-bottom: 24px;
    transition: background 0.3s ease;
  }
  html[data-mode="dream"] .hero {
    background: radial-gradient(120% 100% at 0% 0%, rgba(167,139,250,0.22), transparent 60%), var(--bg-elev);
  }
  .hero-eyebrow {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 14px;
    font-family: var(--mono);
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 999px;
    font-weight: 700;
    background: var(--accent-bg);
    color: var(--accent);
    border: 1px solid var(--accent-border);
  }
  .cat-pill {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
  }
  h1 {
    margin: 0 0 10px;
    font-size: clamp(26px, 4vw, 40px);
    line-height: 1.18;
    letter-spacing: -0.02em;
  }
  .subtitle { margin: 0 0 22px; color: var(--muted); font-size: 15px; }
  .lens-box {
    border-radius: 14px;
    padding: 18px 20px;
    border: 1px solid var(--border);
    margin-bottom: 16px;
  }
  html[data-mode="dream"] .lens-dream { display: block; background: var(--dream-bg); border-color: rgba(167,139,250,0.45); }
  html[data-mode="dream"] .lens-reality { display: none; }
  html[data-mode="reality"] .lens-dream { display: none; }
  html[data-mode="reality"] .lens-reality { display: block; background: var(--accent-bg); border-color: var(--accent-border); }
  html[data-mode="split"] .lens-dream { display: block; background: var(--dream-bg); border-color: rgba(167,139,250,0.45); }
  html[data-mode="split"] .lens-reality { display: block; background: var(--accent-bg); border-color: var(--accent-border); }
  .lens-label {
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    margin-bottom: 6px;
  }
  .roast-card {
    border-left: 4px solid var(--gold);
    background: linear-gradient(90deg, rgba(245,197,66,0.12), transparent 72%);
    padding: 16px 20px;
    border-radius: 0 12px 12px 0;
    margin-top: 14px;
  }
  html[data-mode="dream"] .roast-card { opacity: 0.3; filter: blur(3px); }
  .roast-label {
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: var(--gold);
    text-transform: uppercase;
    margin-bottom: 6px;
  }
  .roast-text { font-size: 16px; font-weight: 600; }
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 12px;
    margin: 20px 0 34px;
  }
  .stat-card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 16px 18px;
  }
  .stat-label { font-family: var(--mono); font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
  .stat-value { font-size: 24px; font-weight: 800; margin-top: 6px; letter-spacing: -0.02em; }
  .stat-delta { font-size: 12px; color: var(--accent); margin-top: 4px; font-family: var(--mono); }
  section { margin-bottom: 38px; }
  .sec-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 1px solid var(--border);
    padding-bottom: 10px;
    margin-bottom: 18px;
  }
  .sec-title h2 { margin: 0; font-size: 19px; letter-spacing: -0.01em; }
  .sec-title span { font-family: var(--mono); font-size: 11px; color: var(--muted); text-transform: uppercase; }
  .palette-row {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 14px;
    margin-bottom: 14px;
    overflow: hidden;
  }
  .palette-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 11px 16px;
    border-bottom: 1px solid var(--border);
    background: rgba(255,255,255,0.02);
  }
  .palette-aspect { font-weight: 700; font-size: 14px; }
  .palette-tag {
    font-family: var(--mono);
    font-size: 11px;
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--accent-bg);
    color: var(--accent);
    border: 1px solid var(--accent-border);
  }
  .palette-grid { display: grid; grid-template-columns: 1fr 1fr; }
  @media (max-width: 720px) { .palette-grid { grid-template-columns: 1fr; } }
  .palette-col { padding: 15px 18px; transition: opacity 0.2s ease, filter 0.2s ease; }
  .dream-col { background: var(--dream-bg); border-right: 1px solid var(--border); }
  .reality-col { background: var(--reality-bg); }
  html[data-mode="dream"] .reality-col { opacity: 0.22; filter: blur(1.5px); }
  html[data-mode="reality"] .dream-col { opacity: 0.6; }
  .col-eyebrow { font-family: var(--mono); font-size: 10px; font-weight: 700; letter-spacing: 0.1em; color: var(--muted); margin-bottom: 6px; }
  .col-body { font-size: 14px; }
  .col-ref { font-family: var(--mono); font-size: 11px; color: var(--muted); margin-top: 8px; }
  .timeline { position: relative; padding-left: 16px; }
  .tl-item {
    display: grid;
    grid-template-columns: 115px 18px 1fr;
    gap: 10px;
    margin-bottom: 14px;
    align-items: start;
  }
  @media (max-width: 640px) { .tl-item { grid-template-columns: 1fr; } .tl-dot { display: none; } }
  .tl-time { font-family: var(--mono); font-size: 12px; color: var(--muted); padding-top: 12px; text-align: right; }
  .tl-dot {
    width: 10px; height: 10px; border-radius: 50%;
    background: var(--accent); margin: 16px auto 0;
    box-shadow: 0 0 0 4px var(--accent-bg);
  }
  .tl-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; }
  .tl-meta { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; flex-wrap: wrap; }
  .tl-actor { font-weight: 700; font-size: 13px; }
  .tl-src { font-family: var(--mono); font-size: 10px; color: var(--muted); border: 1px solid var(--border); padding: 1px 7px; border-radius: 999px; }
  .tl-event { font-size: 14px; }
  .tl-note { font-size: 12px; color: var(--gold); margin-top: 6px; }
  .tl-mood { font-family: var(--mono); font-size: 10px; color: var(--gold); border: 1px solid var(--border); padding: 1px 7px; border-radius: 999px; }
  .tl-quote { font-size: 13px; color: var(--muted); margin-top: 7px; font-style: italic; border-left: 2px solid var(--border); padding-left: 9px; }
  .tl-quote a, .tl-link a { color: var(--accent); text-decoration: none; font-style: normal; }
  .tl-voices { font-family: var(--mono); font-size: 11px; color: var(--muted); margin-top: 6px; }
  .tl-link { font-family: var(--mono); font-size: 11px; margin-top: 5px; word-break: break-all; }
  .whois-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
  .whois-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
  .whois-top { display: flex; justify-content: space-between; gap: 8px; align-items: start; margin-bottom: 8px; }
  .whois-name { font-weight: 800; font-size: 16px; }
  .whois-role { font-size: 12px; color: var(--muted); }
  .whois-handle { font-family: var(--mono); font-size: 11px; color: var(--reality); }
  .whois-summary { font-size: 13px; margin-bottom: 10px; }
  .whois-signals { display: flex; flex-wrap: wrap; gap: 6px; }
  .sig-chip { font-family: var(--mono); font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.05); border: 1px solid var(--border); }
  .receipt-item { display: flex; gap: 12px; align-items: baseline; padding: 11px 14px; border-bottom: 1px solid var(--border); }
  .receipt-src { font-family: var(--mono); font-size: 10px; text-transform: uppercase; padding: 2px 7px; border-radius: 6px; border: 1px solid var(--border); color: var(--muted); flex-shrink: 0; }
  .receipt-link { color: var(--text); text-decoration: none; font-weight: 600; font-size: 14px; }
  .receipt-link:hover { color: var(--accent); text-decoration: underline; }
  .receipt-quote { font-size: 13px; color: var(--muted); margin-top: 3px; font-style: italic; }
  .unknowns { padding-left: 20px; color: var(--muted); font-size: 14px; }
  footer {
    margin-top: 56px;
    padding-top: 18px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--muted);
  }
  .toast {
    position: fixed;
    bottom: 24px;
    right: 24px;
    background: var(--text);
    color: var(--bg);
    font-family: var(--mono);
    font-size: 12px;
    padding: 10px 16px;
    border-radius: 10px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease;
    z-index: 90;
  }
  .toast.show { opacity: 1; }
  @media print {
    .topbar, .toast { display: none !important; }
    body { background: #fff !important; color: #111 !important; }
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <span class="brand-dot"></span>
        <strong>WIND.AI</strong>
        <span>// ${escapeHtml(d.slug)}</span>
        <span class="kbd-hint" title="Press D to flip Dream vs. Reality">D</span>
      </div>
      <div class="controls">
        <div class="mode-switch" role="group" aria-label="Facts vs Narrative lens toggle">
          <button class="mode-btn" data-set-mode="dream"><span class="l-zh">风向/媒体向</span><span class="l-en">Narrative</span></button>
          <button class="mode-btn active" data-set-mode="reality"><span class="l-zh">事实像</span><span class="l-en">Facts</span></button>
          <button class="mode-btn" data-set-mode="split"><span class="l-zh">双镜对照</span><span class="l-en">Split</span></button>
        </div>
        <button class="action-btn primary" id="png-x-btn" title="1200×630 Landscape Share Card for X & GitHub"><span class="l-zh">存横图 PNG</span><span class="l-en">PNG 1200×630</span></button>
        <button class="action-btn primary" id="png-poster-btn" title="900×1400 Vertical Long Poster for WeChat & Xiaohongshu"><span class="l-zh">存长图海报</span><span class="l-en">Poster PNG</span></button>
        <button class="action-btn" id="copy-social-btn"><span class="l-zh">复制发群/X</span><span class="l-en">Copy for X</span></button>
        <button class="action-btn" id="copy-pack-btn"><span class="l-zh">复制 AI 包</span><span class="l-en">Copy .wind.md</span></button>
        <button class="action-btn" id="lang-btn">EN/中</button>
        <button class="action-btn" id="theme-btn">◐</button>
      </div>
    </div>
  </header>

  <main class="wrap">
    <div class="hero">
      <div class="hero-eyebrow">
        <span class="badge">${escapeHtml(d.verdict_badge)}</span>
        <span class="cat-pill">${escapeHtml(d.category)}</span>
        <span class="cat-pill">CONFIDENCE: ${escapeHtml(d.confidence)}</span>
        <span class="cat-pill">${escapeHtml(d.generated_at.slice(0, 16).replace('T', ' '))} UTC</span>
      </div>
      <h1>${escapeHtml(d.title)}</h1>
      ${d.subtitle ? `<p class="subtitle">${escapeHtml(d.subtitle)}</p>` : ''}

      <div class="lens-box lens-dream">
        <div class="lens-label"><span class="l-zh">🌊 风向 / 媒体向 — 主流舆论怎么看、情绪往哪走</span><span class="l-en">🌊 NARRATIVE / SENTIMENT — HOW THE CROWD &amp; MEDIA FRAME IT</span></div>
        <div>${escapeHtml(d.tldr_narrative || 'No narrative summary provided.')}</div>
      </div>

      <div class="lens-box lens-reality">
        <div class="lens-label"><span class="l-zh">📌 事实像 — 纯粹发生了什么（去情绪化实锤）</span><span class="l-en">📌 FACTUAL GROUND TRUTH — WHAT ACTUALLY HAPPENED</span></div>
        <div>${escapeHtml(d.tldr_facts || 'No factual summary provided.')}</div>
      </div>

      ${d.roast_verdict ? `
      <div class="roast-card">
        <div class="roast-label"><span class="l-zh">⚡ WIND 一针见血 // EVIDENCE-LOCKED VERDICT</span><span class="l-en">⚡ WIND VERDICT // EVIDENCE-LOCKED</span></div>
        <div class="roast-text">${escapeHtml(d.roast_verdict)}</div>
      </div>
      ` : ''}
    </div>

    ${d.stats.length ? `<div class="stats-grid">${statsHtml}</div>` : ''}

    ${d.timeline.length ? `
    <section id="timeline">
      <div class="sec-title">
        <h2><span class="l-zh">编年史 · 事件时间线（核心主干）</span><span class="l-en">Chronicle · Verified Timeline</span></h2>
        <span>${d.timeline.length} chronological beats</span>
      </div>
      <div class="timeline">${timelineHtml}</div>
    </section>
    ` : ''}

    ${d.palette.length ? `
    <section id="palette">
      <div class="sec-title">
        <h2><span class="l-zh">调色盘 · 风向/宣称 vs. 事实像</span><span class="l-en">Palette · Narrative vs. Facts</span></h2>
        <span>${d.palette.length} aligned contrasts</span>
      </div>
      ${paletteHtml}
    </section>
    ` : ''}

    ${d.whois.length ? `
    <section id="whois">
      <div class="sec-title">
        <h2><span class="l-zh">实体档案 · 公开履历</span><span class="l-en">Whois · Public Track Record</span></h2>
        <span>${d.whois.length} entities</span>
      </div>
      <div class="whois-grid">${whoisHtml}</div>
    </section>
    ` : ''}

    ${d.receipts.length ? `
    <section id="receipts">
      <div class="sec-title">
        <h2><span class="l-zh">一手实锤 · 原始信源</span><span class="l-en">Receipts · Primary Anchors</span></h2>
        <span>${d.receipts.length} anchored sources</span>
      </div>
      <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:14px;overflow:hidden;">
        ${receiptsHtml}
      </div>
    </section>
    ` : ''}

    ${d.open_unknowns.length ? `
    <section id="unknowns">
      <div class="sec-title">
        <h2><span class="l-zh">未证实边界 · Open Unknowns</span><span class="l-en">Open Unknowns · Epistemic Boundary</span></h2>
        <span>verify everything yourself</span>
      </div>
      <ul class="unknowns">${unknownsHtml}</ul>
    </section>
    ` : ''}

    <footer>
      <div>Compiled by <strong>Wind.ai</strong> · Your agent is 6 months behind reality. Give it your live internet speed.</div>
      <div><code>npx skills add Spearmintai/wind.ai -g</code></div>
    </footer>
  </main>

  <div class="toast" id="toast">Done</div>

<script type="application/json" id="wind-data">${embeddedData}</script>
<script>
(() => {
  const payload = JSON.parse(document.getElementById('wind-data').textContent);
  const D = payload.dossier;
  const ACCENT = payload.accent || '#ff8a2b';
  const AI_PACK_MD = payload.packMarkdown || '';
  const root = document.documentElement;

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2300);
  }

  function setMode(mode) {
    root.setAttribute('data-mode', mode);
    document.querySelectorAll('[data-set-mode]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-set-mode') === mode);
    });
  }

  document.querySelectorAll('[data-set-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.getAttribute('data-set-mode')));
  });

  // Keyboard shortcut: press D to flip Dream <-> Reality
  document.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'd' || e.key === 'D') {
      const cur = root.getAttribute('data-mode');
      setMode(cur === 'dream' ? 'reality' : 'dream');
      showToast(cur === 'dream' ? 'Switched to REALITY mode' : 'Switched to DREAM mode');
    }
  });

  document.getElementById('theme-btn').addEventListener('click', () => {
    root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('lang-btn').addEventListener('click', () => {
    const next = root.getAttribute('data-lang') === 'zh' ? 'en' : 'zh';
    root.setAttribute('data-lang', next);
    showToast(next === 'zh' ? '界面已切至中文' : 'UI switched to English');
  });

  document.getElementById('copy-pack-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(AI_PACK_MD);
      showToast('Copied AI Context Pack (.wind.md)');
    } catch {
      prompt('Copy AI Context Pack (.wind.md):', AI_PACK_MD);
    }
  });

  document.getElementById('copy-social-btn').addEventListener('click', async () => {
    const topReceipt = D.receipts && D.receipts[0] && D.receipts[0].url ? D.receipts[0].url : '';
    const text = [
      '⚡ [' + D.verdict_badge + '] ' + D.title,
      '',
      '🔨 ' + (D.roast_verdict || D.tldr_reality),
      topReceipt ? ('📎 Receipt: ' + topReceipt) : '',
      '#WindAI — npx skills add Spearmintai/wind.ai -g',
    ].filter(Boolean).join('\\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied share summary for X / WeChat');
    } catch {
      prompt('Copy share summary:', text);
    }
  });

  // --- Client-side Zero-Dep Canvas Share Card Generator ---
  function wrapCanvasText(ctx, text, maxWidth, maxLines) {
    const chars = Array.from(String(text || ''));
    const lines = [];
    let line = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === '\\n') {
        lines.push(line);
        line = '';
        continue;
      }
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = ch;
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
          return lines;
        }
      } else {
        line = test;
      }
    }
    if (line && lines.length < maxLines) lines.push(line);
    return lines;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function downloadCanvas(canvas, filename) {
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Saved ' + filename);
  }

  // 1) Landscape 1200x630 Card for X / GitHub
  function renderLandscapePng() {
    const W = 1200, H = 630;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#090a0f';
    ctx.fillRect(0, 0, W, H);

    // Subtle accent glow top right
    const g = ctx.createRadialGradient(W, 0, 40, W, 0, 620);
    g.addColorStop(0, 'rgba(255, 138, 43, 0.22)');
    g.addColorStop(1, 'rgba(9, 10, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = ACCENT;
    ctx.font = 'bold 16px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('⚡ WIND.AI // HAMMER DOSSIER', 48, 48);

    // Verdict pill
    const badgeText = String(D.verdict_badge || '').slice(0, 44);
    ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
    const bw = Math.min(ctx.measureText(badgeText).width + 28, 520);
    roundRect(ctx, W - bw - 48, 26, bw, 32, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.fillText(badgeText, W - bw - 34, 47);

    // Title
    ctx.fillStyle = '#eef1f7';
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    const titleLines = wrapCanvasText(ctx, D.title, W - 96, 2);
    titleLines.forEach((ln, i) => ctx.fillText(ln, 48, 104 + i * 44));

    // Split Dream vs Reality panels
    const panelY = 186, panelH = 228, panelW = (W - 116) / 2;
    // Dream (left)
    roundRect(ctx, 48, panelY, panelW, panelH, 16);
    ctx.fillStyle = 'rgba(167, 139, 250, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.45)';
    ctx.stroke();
    ctx.fillStyle = '#c4b5fd';
    ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('🌊 NARRATIVE · 风向 / 媒体向', 68, panelY + 32);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '18px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    const dreamLines = wrapCanvasText(ctx, D.tldr_narrative || D.tldr_dream || (D.palette[0] && D.palette[0].dream) || '', panelW - 40, 6);
    dreamLines.forEach((ln, i) => ctx.fillText(ln, 68, panelY + 66 + i * 26));

    // Facts (right)
    const rx = 48 + panelW + 20;
    roundRect(ctx, rx, panelY, panelW, panelH, 16);
    ctx.fillStyle = 'rgba(255, 59, 92, 0.13)';
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('📌 FACTS · 事实像（实际发生了什么）', rx + 20, panelY + 32);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '18px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    const realLines = wrapCanvasText(ctx, D.tldr_facts || D.tldr_reality || (D.palette[0] && D.palette[0].reality) || '', panelW - 40, 6);
    realLines.forEach((ln, i) => ctx.fillText(ln, rx + 20, panelY + 66 + i * 26));

    // Roast Verdict box
    const roastY = 434;
    roundRect(ctx, 48, roastY, W - 96, 122, 14);
    ctx.fillStyle = 'rgba(245, 197, 66, 0.10)';
    ctx.fill();
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(48, roastY, 6, 122);
    ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('⚡ SAVAGE VERDICT // 毒舌判词', 70, roastY + 28);
    ctx.fillStyle = '#fefce8';
    ctx.font = 'bold 19px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    const roastLines = wrapCanvasText(ctx, D.roast_verdict || '', W - 140, 3);
    roastLines.forEach((ln, i) => ctx.fillText(ln, 70, roastY + 58 + i * 26));

    // Footer watermark
    ctx.fillStyle = '#939bb0';
    ctx.font = '13px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('wind.ai · npx skills add Spearmintai/wind.ai -g', 48, H - 26);
    ctx.fillText((D.generated_at || '').slice(0, 10) + ' · ' + D.slug, W - 340, H - 26);

    downloadCanvas(canvas, 'wind-' + D.slug + '-card-1200x630.png');
  }

  // 2) Vertical Poster 900x1400 for WeChat Groups & Xiaohongshu
  function renderPosterPng() {
    const W = 900, H = 1400;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#090a0f';
    ctx.fillRect(0, 0, W, H);

    const g = ctx.createRadialGradient(W / 2, 0, 40, W / 2, 0, 720);
    g.addColorStop(0, 'rgba(255, 138, 43, 0.24)');
    g.addColorStop(1, 'rgba(9, 10, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    let y = 58;
    ctx.fillStyle = ACCENT;
    ctx.font = 'bold 18px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('⚡ WIND.AI // 锤锤包 HAMMER POSTER', 48, y);

    y += 28;
    roundRect(ctx, 48, y, W - 96, 40, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.font = 'bold 16px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(String(D.verdict_badge || ''), 68, y + 26);

    y += 88;
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 38px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    const tLines = wrapCanvasText(ctx, D.title, W - 96, 3);
    tLines.forEach((ln) => { ctx.fillText(ln, 48, y); y += 50; });

    // Roast card first on poster (highest screenshot punch!)
    y += 8;
    const roastLines = wrapCanvasText(ctx, D.roast_verdict || D.tldr_reality, W - 140, 5);
    const roastH = 54 + roastLines.length * 30;
    roundRect(ctx, 48, y, W - 96, roastH, 16);
    ctx.fillStyle = 'rgba(245, 197, 66, 0.12)';
    ctx.fill();
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(48, y, 7, roastH);
    ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('⚡ 毒舌判词 // SAVAGE VERDICT', 72, y + 30);
    ctx.fillStyle = '#fefce8';
    ctx.font = 'bold 21px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif';
    roastLines.forEach((ln, i) => ctx.fillText(ln, 72, y + 64 + i * 30));
    y += roastH + 26;

    // Top 3 Palette Rows
    ctx.fillStyle = '#939bb0';
    ctx.font = 'bold 15px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('🎨 调色盘 // 风向/媒体向 vs. 事实像', 48, y);
    y += 20;

    const rows = (D.palette || []).slice(0, 3);
    for (const row of rows) {
      if (y > H - 180) break;
      const dLines = wrapCanvasText(ctx, '🌊 风向: ' + (row.narrative || row.dream || ''), W - 136, 3);
      const rLines = wrapCanvasText(ctx, '📌 事实: ' + (row.facts || row.reality || ''), W - 136, 4);
      const boxH = 58 + (dLines.length + rLines.length) * 26 + 16;
      roundRect(ctx, 48, y, W - 96, boxH, 14);
      ctx.fillStyle = '#151824';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.stroke();

      ctx.fillStyle = '#eef1f7';
      ctx.font = 'bold 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(String(row.aspect || '').slice(0, 36), 68, y + 32);

      if (row.tag) {
        ctx.fillStyle = ACCENT;
        ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText('[' + row.tag + ']', W - 210, y + 32);
      }

      let cy = y + 64;
      ctx.fillStyle = '#c4b5fd';
      ctx.font = '17px "PingFang SC", "Microsoft YaHei", sans-serif';
      dLines.forEach((ln) => { ctx.fillText(ln, 68, cy); cy += 26; });
      cy += 6;
      ctx.fillStyle = '#f1f5f9';
      rLines.forEach((ln) => { ctx.fillText(ln, 68, cy); cy += 26; });

      y += boxH + 16;
    }

    // Footer bar
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(48, H - 84);
    ctx.lineTo(W - 48, H - 84);
    ctx.stroke();
    ctx.fillStyle = '#eef1f7';
    ctx.font = 'bold 16px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('WIND.AI — Give your AI your live internet speed.', 48, H - 52);
    ctx.fillStyle = '#939bb0';
    ctx.font = '14px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('npx skills add Spearmintai/wind.ai -g  ·  ' + (D.generated_at || '').slice(0, 10), 48, H - 26);

    downloadCanvas(canvas, 'wind-' + D.slug + '-poster-900x1400.png');
  }

  document.getElementById('png-x-btn').addEventListener('click', renderLandscapePng);
  document.getElementById('png-poster-btn').addEventListener('click', renderPosterPng);
})();
</script>
</body>
</html>`;
}
