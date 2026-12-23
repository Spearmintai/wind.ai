/**
 * Shared utilities for Wind.ai CLI, providers, and compilers.
 * Zero external runtime dependencies — pure Node 20+ ESM.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const WIND_VERSION = '2.3.1';
export const DEFAULT_TIMEOUT_MS = 12_000;
export const USER_AGENT = `wind-ai/${WIND_VERSION} (+https://wind.ai; federated-live-intel)`;

/**
 * Resolve the local Wind data directory (~/.wind or $WIND_HOME).
 */
export function getWindHome() {
  return process.env.WIND_HOME
    ? path.resolve(process.env.WIND_HOME)
    : path.join(os.homedir(), '.wind');
}

/**
 * Resolve project-local .wind/packs directory (or fallback to ~/.wind/packs).
 */
export function getPacksDir(cwd = process.cwd(), global = false) {
  const base = global ? getWindHome() : path.join(cwd, '.wind');
  const dir = path.join(base, 'packs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function ensureWindHome() {
  const home = getWindHome();
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(home, 'packs'), { recursive: true });
  fs.mkdirSync(path.join(home, 'sweeps'), { recursive: true });
  return home;
}

/**
 * Convert an arbitrary query or title into a clean filesystem-safe slug.
 * Preserves CJK characters cleanly while hashing if empty.
 */
export function slugify(input, maxLen = 48) {
  const raw = String(input || '').trim();
  const cleaned = raw
    .toLowerCase()
    .replace(/https?:\/\//g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  if (cleaned) return cleaned;
  return 'wind-' + crypto.createHash('sha1').update(raw || String(Date.now())).digest('hex').slice(0, 8);
}

/**
 * Fetch wrapper with timeout, clean headers, and structured error handling.
 */
export async function fetchWithTimeout(url, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...rest,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        ...headers,
      },
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, options = {}) {
  const res = await fetchWithTimeout(url, options);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

export async function fetchText(url, options = {}) {
  const res = await fetchWithTimeout(url, options);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 200)}`);
  }
  return res.text();
}

/**
 * Normalize a timestamp (epoch s, epoch ms, ISO string) to ISO-8601 UTC string.
 */
export function toIsoTime(value) {
  if (!value) return null;
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Truncate text cleanly at word/char boundary without breaking surrogate pairs.
 */
export function clipText(text, maxChars = 600) {
  if (!text) return '';
  const clean = String(text).replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, maxChars - 1).trimEnd() + '…';
}

/**
 * True when the query is a single ASCII token (e.g. "Hypit", "GPT-Ada", "karpathy",
 * "hypit-ai/hypit") that must be matched as an exact word/token instead of a fuzzy
 * substring. Search backends (HN Algolia, web engines) typo/prefix-match such tokens
 * to unrelated words ("Hypit" → "hypothesis"); this lets callers filter that noise.
 * CJK and multi-word queries return false (substring matching is the right behavior).
 */
export function isExactTokenQuery(query) {
  const q = String(query || '').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (!q || /\s/.test(q)) return false;
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(q)) return false;
  return q.length >= 2 && q.length <= 40;
}

export function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Word/token-boundary match for one term against a lowercased haystack.
 * ASCII terms require a token boundary: "hypit" matches "Hypit", "hypit.ai",
 * "hypit-ai/hypit" but NOT "hypitoken" or "xhypit". CJK / mixed terms fall back
 * to plain substring matching.
 */
export function textHasToken(haystackLower, termLower) {
  const t = String(termLower || '');
  if (!t) return false;
  if (/^[\x21-\x7e]+$/.test(t)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}(?=$|[^a-z0-9])`);
    return re.test(String(haystackLower || ''));
  }
  return String(haystackLower || '').includes(t);
}

/**
 * Extract normalized query terms: strips quotes and leading @/#, and for "owner/repo"
 * style single tokens also returns the individual halves so related mentions score.
 */
export function extractQueryTerms(query) {
  const cleaned = String(query || '')
    .trim()
    .toLowerCase()
    .replace(/["'“”‘’]/g, ' ')
    .replace(/(^|\s)[@#]/g, '$1');
  let terms = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length === 1 && terms[0].includes('/') && !/^https?:/.test(terms[0])) {
    const [a, b] = terms[0].split('/');
    if (a && b) terms = [terms[0], a, b];
  }
  return terms;
}

/**
 * Relevance 0..1 of an item for a query.
 *  - Single-token queries ("Hypit", "karpathy", "owner/repo") use exact token boundaries.
 *  - Multi-word / CJK queries keep substring matching (prefix hits count).
 */
export function queryRelevance(item, query) {
  const haystack = `${item?.title || ''} ${item?.snippet || ''} ${item?.author || ''} ${item?.url || ''}`.toLowerCase();
  const terms = extractQueryTerms(query);
  if (terms.length === 0) return 0.5;
  const exact = isExactTokenQuery(query);
  let hits = 0;
  for (const t of terms) {
    if (exact ? textHasToken(haystack, t) : haystack.includes(t)) hits += 1;
  }
  return hits / terms.length;
}

/**
 * Strip basic HTML tags and decode common entities for clean snippets.
 */
export function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escape HTML special characters safely for template rendering.
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parse a since window like "1h", "24h", "7d", "30d", "180d" into seconds ago.
 */
export function parseSinceSeconds(since) {
  if (!since) return null;
  const m = String(since).trim().match(/^(\d+)\s*([mhdw])$/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86400 : 604800;
  return n * mult;
}

/**
 * Read JSON file with BOM tolerance (common on Windows exports).
 */
export function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

/**
 * Load local config from ~/.wind/config.json if present.
 */
export function loadConfig() {
  const cfgPath = path.join(getWindHome(), 'config.json');
  if (!fs.existsSync(cfgPath)) return {};
  try {
    return readJsonFile(cfgPath);
  } catch {
    return {};
  }
}

export function saveConfig(patch) {
  ensureWindHome();
  const cfgPath = path.join(getWindHome(), 'config.json');
  const next = { ...loadConfig(), ...patch };
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return next;
}

/**
 * Resolve an API key or config setting from env first, then ~/.wind/config.json.
 */
export function getSetting(envKey, configKey = envKey) {
  if (process.env[envKey]) return process.env[envKey];
  const cfg = loadConfig();
  return cfg[configKey] || null;
}

/**
 * Simple CLI argument parser supporting flags (--key value, --bool, -k val) and positionals.
 */
export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const key = token.slice(1);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}
