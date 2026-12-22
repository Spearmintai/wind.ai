/**
 * Local Human Browsing Memory & Private Group-Chat Provider ("Same Internet Speed as You").
 * Zero anti-bot friction, 100% local read-only:
 *  1) Passive feed (~/.wind/recent.jsonl) written by the Wind Chrome Extension or `wind ingest`
 *  2) Local Chrome / Edge / Brave History SQLite (copied to temp file so it works while browser is open!)
 *  3) Optional WeChat / group-chat export files (plain text, JSON, or we2api local HTTP endpoint)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getWindHome, clipText, toIsoTime, getSetting, fetchJson } from '../utils.mjs';

export const name = 'local';
export const label = 'Local Memory (Chrome History + Passive Feed + Chat Drops)';
export const requiresAuth = false;

/**
 * Candidate Chrome/Edge/Brave History SQLite locations across Windows, macOS, Linux.
 */
export function detectBrowserHistoryPaths() {
  const home = os.homedir();
  const candidates = [];

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates.push(
      { browser: 'Chrome', file: path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'History') },
      { browser: 'Edge', file: path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'History') },
      { browser: 'Brave', file: path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'History') },
      { browser: 'Arc', file: path.join(localAppData, 'Packages', 'TheBrowserCompany.Arc_ttt1ap7aakyb4', 'LocalCache', 'Local', 'Arc', 'User Data', 'Default', 'History') }
    );
  } else if (process.platform === 'darwin') {
    const sup = path.join(home, 'Library', 'Application Support');
    candidates.push(
      { browser: 'Chrome', file: path.join(sup, 'Google', 'Chrome', 'Default', 'History') },
      { browser: 'Arc', file: path.join(sup, 'Arc', 'User Data', 'Default', 'History') },
      { browser: 'Brave', file: path.join(sup, 'BraveSoftware', 'Brave-Browser', 'Default', 'History') },
      { browser: 'Edge', file: path.join(sup, 'Microsoft Edge', 'Default', 'History') }
    );
  } else {
    const cfg = path.join(home, '.config');
    candidates.push(
      { browser: 'Chrome', file: path.join(cfg, 'google-chrome', 'Default', 'History') },
      { browser: 'Chromium', file: path.join(cfg, 'chromium', 'Default', 'History') },
      { browser: 'Brave', file: path.join(cfg, 'BraveSoftware', 'Brave-Browser', 'Default', 'History') }
    );
  }

  return candidates.filter((c) => fs.existsSync(c.file));
}

/**
 * Safely read Chromium History SQLite by copying to a temporary file first (never locks Chrome).
 * Uses Node 22.5+ built-in `node:sqlite` (zero native compilation!).
 */
export async function readBrowserHistory({ query = '', limit = 30, hours = 72, customPath = null } = {}) {
  const targets = customPath
    ? [{ browser: 'Custom', file: path.resolve(customPath) }]
    : detectBrowserHistoryPaths();

  if (targets.length === 0) return [];

  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return [];
  }

  const results = [];
  // Chrome epoch starts at 1601-01-01T00:00:00Z in microseconds.
  const CHROME_EPOCH_OFFSET_US = 11644473600n * 1000000n;
  const cutoffMs = BigInt(Date.now() - hours * 3600 * 1000);
  const cutoffChromeUs = cutoffMs * 1000n + CHROME_EPOCH_OFFSET_US;
  const qLower = String(query || '').trim().toLowerCase();

  for (const target of targets) {
    if (!fs.existsSync(target.file)) continue;
    const tmpCopy = path.join(
      os.tmpdir(),
      `wind-hist-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.sqlite`
    );
    try {
      fs.copyFileSync(target.file, tmpCopy);
      const db = new DatabaseSync(tmpCopy, { readOnly: true, readBigInts: true });
      try {
        const stmt = db.prepare(`
          SELECT url, title, visit_count, last_visit_time
          FROM urls
          WHERE last_visit_time >= ?
          ORDER BY last_visit_time DESC
          LIMIT ?
        `);
        const rows = stmt.all(cutoffChromeUs, BigInt(Math.max(limit * 5, 200)));
        for (const row of rows) {
          const url = String(row.url || '');
          const title = String(row.title || '');
          if (!url.startsWith('http')) continue;
          if (qLower && !url.toLowerCase().includes(qLower) && !title.toLowerCase().includes(qLower)) {
            continue;
          }
          const lastVisitUs = BigInt(row.last_visit_time || 0n);
          const unixMs = Number((lastVisitUs - CHROME_EPOCH_OFFSET_US) / 1000n);
          const visits = Number(row.visit_count || 1n);
          results.push({
            source: 'chrome_history',
            kind: 'browsing_history',
            id: `hist-${target.browser.toLowerCase()}-${results.length}`,
            title: title || url,
            author: `${target.browser} (local)`,
            published_at: toIsoTime(unixMs),
            url,
            snippet: `Visited ${visits}x in ${target.browser} — ${title || url}`,
            metrics: { visit_count: visits, browser: target.browser },
            signal_role: 'user_browsing_memory',
          });
          if (results.length >= limit) break;
        }
      } finally {
        db.close();
      }
    } catch {
      // Ignore inaccessible browser profiles cleanly
    } finally {
      try { fs.unlinkSync(tmpCopy); } catch {}
    }
  }

  return results.slice(0, limit);
}

/**
 * Read ~/.wind/recent.jsonl (passively captured tabs from Wind Chrome Extension or `wind ingest`).
 */
export function readPassiveFeed({ query = '', limit = 30 } = {}) {
  const feedPath = path.join(getWindHome(), 'recent.jsonl');
  if (!fs.existsSync(feedPath)) return [];

  const qTerms = String(query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const lines = fs.readFileSync(feedPath, 'utf8').split(/\r?\n/).filter(Boolean).reverse();
  const out = [];

  for (const line of lines) {
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const haystack = `${rec.title || ''} ${rec.url || ''} ${rec.text || rec.snippet || ''} ${rec.author || ''} ${(rec.tags || []).join(' ')}`.toLowerCase();
    if (qTerms.length > 0 && !qTerms.some((t) => haystack.includes(t))) {
      continue;
    }
    out.push({
      source: rec.source || 'wind_feed',
      kind: rec.kind || 'captured_page',
      id: rec.id || `feed-${out.length}`,
      title: rec.title || rec.url || '(captured item)',
      author: rec.author || 'local_capture',
      published_at: toIsoTime(rec.captured_at || rec.published_at),
      url: rec.url || '',
      snippet: clipText(rec.text || rec.snippet || '', 800),
      metrics: rec.metrics || {},
      signal_role: rec.signal_role || 'user_browsing_memory',
    });
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Append a captured page or chat chunk into ~/.wind/recent.jsonl.
 */
export function appendPassiveFeed(record) {
  const home = getWindHome();
  fs.mkdirSync(home, { recursive: true });
  const feedPath = path.join(home, 'recent.jsonl');
  const normalized = {
    id: record.id || `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source: record.source || 'wind_feed',
    kind: record.kind || 'captured_page',
    title: record.title || '',
    author: record.author || 'local',
    url: record.url || '',
    text: String(record.text || record.snippet || '').slice(0, 12_000),
    captured_at: record.captured_at || new Date().toISOString(),
    signal_role: record.signal_role || 'user_browsing_memory',
    metrics: record.metrics || {},
  };
  fs.appendFileSync(feedPath, JSON.stringify(normalized) + '\n', 'utf8');
  return normalized;
}

/**
 * Optional local we2api / group-chat HTTP bridge if WE2API_URL is configured.
 */
export async function searchWe2Api(query, limit = 15) {
  const url = getSetting('WE2API_URL', 'we2apiUrl');
  if (!url) return [];
  try {
    const data = await fetchJson(
      `${url.replace(/\/$/, '')}/api/messages/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      { timeoutMs: 5000 }
    );
    const msgs = Array.isArray(data?.messages) ? data.messages : Array.isArray(data) ? data : [];
    return msgs.slice(0, limit).map((m, i) => ({
      source: 'wechat',
      kind: 'group_chat',
      id: `wx-${m.id || i}`,
      title: `[${m.group || m.room || 'Group'}] ${m.sender || 'member'}`,
      author: m.sender || 'unknown',
      published_at: toIsoTime(m.timestamp || m.time),
      url: '',
      snippet: clipText(m.content || m.text || '', 600),
      metrics: { group: m.group || m.room || null },
      signal_role: 'private_group_intel',
    }));
  } catch {
    return [];
  }
}

export async function search(query, opts = {}) {
  const limit = Math.min(Number(opts.limit) || 12, 40);
  let hours = Number(opts.hours) || 72;
  if (!opts.hours && opts.since) {
    const m = String(opts.since).trim().match(/^(\d+)\s*([hdw])$/i);
    if (m) {
      const n = Number(m[1]);
      const u = m[2].toLowerCase();
      hours = u === 'h' ? n : u === 'd' ? n * 24 : n * 168;
    }
  }
  const [feed, hist, wx] = await Promise.all([
    Promise.resolve(readPassiveFeed({ query, limit: Math.ceil(limit / 2) })),
    readBrowserHistory({ query, limit: Math.ceil(limit / 2), hours }),
    searchWe2Api(query, Math.ceil(limit / 2)),
  ]);
  return [...wx, ...feed, ...hist].slice(0, limit);
}
