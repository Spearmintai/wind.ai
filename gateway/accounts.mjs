/**
 * Wind.ai Cloud Accounts & Credits Store (`gateway/accounts.mjs`)
 *
 * Zero-dependency reference implementation of the hosted-service account layer:
 *   - Signup issues a `wind_live_…` API key (only a SHA-256 hash is persisted) + free credits
 *   - Per-call credit deduction with usage ledger (cache hits are free)
 *   - Idempotent top-up webhook credits (Stripe / LemonSqueezy / 爱发电 / WeChat Pay → POST /api/topup)
 *   - Redeem codes for manual top-ups (WIND_REDEEM_CODES="CODE:CREDITS,...")
 *
 * Persistence is a single JSON file (atomic write). For production scale, swap this class
 * for Postgres/SQLite behind the same methods — the HTTP layer does not care.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ensureWindHome, getWindHome } from '../src/utils.mjs';

export const DEFAULT_FREE_CREDITS = 200;
export const DEFAULT_CREDIT_COSTS = { sweep: 1, whois: 2, rep: 2 };
export const MAX_CREDITS_PER_GRANT = 1_000_000;
const MAX_USAGE_ENTRIES = 2000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashApiKey(key) {
  return sha256(`wind-api-key:${key}`);
}

export function generateApiKey() {
  return `wind_live_${crypto.randomBytes(24).toString('base64url')}`;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  const e = normalizeEmail(email);
  return e.length >= 5 && e.length <= 254 && EMAIL_RE.test(e);
}

export function maskApiKey(key) {
  const k = String(key || '');
  if (k.length <= 12) return 'wind_live_…';
  return `${k.slice(0, 14)}…${k.slice(-4)}`;
}

/**
 * Parse "CODE:CREDITS,CODE2:CREDITS" into a Map.
 */
export function parseRedeemCodes(raw) {
  const map = new Map();
  for (const part of String(raw || '').split(',')) {
    const piece = part.trim();
    if (!piece) continue;
    const idx = piece.lastIndexOf(':');
    if (idx <= 0) continue;
    const code = piece.slice(0, idx).trim();
    const credits = Number(piece.slice(idx + 1).trim());
    if (code && Number.isInteger(credits) && credits > 0 && credits <= MAX_CREDITS_PER_GRANT) {
      map.set(code, credits);
    }
  }
  return map;
}

function defaultStorePath() {
  return path.join(getWindHome(), 'cloud-accounts.json');
}

export class AccountStore {
  constructor({ filePath = null, freeCredits = DEFAULT_FREE_CREDITS, costs = {} } = {}) {
    this.filePath = filePath || process.env.WIND_ACCOUNTS_PATH || defaultStorePath();
    this.freeCredits = Number.isFinite(Number(freeCredits)) ? Math.max(0, Math.floor(Number(freeCredits))) : DEFAULT_FREE_CREDITS;
    this.costs = { ...DEFAULT_CREDIT_COSTS, ...costs };
    this.data = this._empty();
    this.load();
  }

  _empty() {
    return {
      schema: 'wind.accounts.v1',
      users: {},
      keys: {},
      usage: [],
      payments: [],
      redeemed: {},
    };
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw);
      this.data = {
        ...this._empty(),
        ...parsed,
        users: parsed.users || {},
        keys: parsed.keys || {},
        usage: Array.isArray(parsed.usage) ? parsed.usage : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        redeemed: parsed.redeemed || {},
      };
    } catch (err) {
      throw new Error(`Failed to load accounts store at ${this.filePath}: ${err.message}`);
    }
  }

  save() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      // getWindHome may not exist yet on first write when a custom path is used
      ensureWindHome();
      throw err;
    }
  }

  publicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      plan: user.plan,
      status: user.status,
      credits: user.credits,
      free_credits_granted: user.free_credits_granted,
      api_key_prefix: user.api_key_prefix,
      created_at: user.created_at,
    };
  }

  getUser(userId) {
    return this.data.users[userId] || null;
  }

  findUserByEmail(email) {
    const e = normalizeEmail(email);
    return Object.values(this.data.users).find((u) => u.email === e) || null;
  }

  findUserByPrefix(prefix) {
    const p = String(prefix || '').trim();
    if (!p) return null;
    const matches = Object.values(this.data.users).filter((u) => u.api_key_prefix === p);
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Create an account and return the raw API key ONCE (only its hash is stored).
   */
  signup({ email, name } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      const err = new Error('A valid email is required');
      err.code = 'email_invalid';
      throw err;
    }
    if (this.findUserByEmail(cleanEmail)) {
      const err = new Error('An account with this email already exists');
      err.code = 'email_exists';
      throw err;
    }

    const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const apiKey = generateApiKey();
    const now = new Date().toISOString();
    const user = {
      id: userId,
      email: cleanEmail,
      name: String(name || '').trim().slice(0, 80) || cleanEmail.split('@')[0],
      created_at: now,
      api_key_hash: hashApiKey(apiKey),
      api_key_prefix: apiKey.slice(0, 18),
      credits: this.freeCredits,
      free_credits_granted: this.freeCredits,
      plan: 'free',
      status: 'active',
    };

    this.data.users[userId] = user;
    this.data.keys[user.api_key_hash] = userId;
    if (this.freeCredits > 0) {
      this._recordUsage(user, { type: 'grant', credits: this.freeCredits, note: 'signup_free_credits' });
    }
    this.save();
    return { user: this.publicUser(user), api_key: apiKey };
  }

  authenticate(token) {
    const t = String(token || '').trim();
    if (!t.startsWith('wind_live_')) return null;
    const userId = this.data.keys[hashApiKey(t)];
    if (!userId) return null;
    const user = this.data.users[userId];
    if (!user || user.status !== 'active') return null;
    return user;
  }

  _recordUsage(user, entry) {
    this.data.usage.push({
      id: `use_${crypto.randomBytes(6).toString('hex')}`,
      ts: new Date().toISOString(),
      user_id: user.id,
      balance_after: user.credits,
      ...entry,
    });
    if (this.data.usage.length > MAX_USAGE_ENTRIES) {
      this.data.usage = this.data.usage.slice(-MAX_USAGE_ENTRIES);
    }
  }

  /**
   * Deduct credits for an endpoint call. Returns { ok, remaining, charged } or { ok:false, reason }.
   */
  charge(userId, { endpoint, query = '', credits = 0, cached = false } = {}) {
    const user = this.data.users[userId];
    if (!user) return { ok: false, reason: 'no_user', remaining: 0 };
    const amount = Math.max(0, Math.floor(Number(credits) || 0));
    if (user.credits < amount) {
      return { ok: false, reason: 'insufficient_credits', remaining: user.credits, required: amount };
    }
    user.credits -= amount;
    this._recordUsage(user, {
      type: 'charge',
      endpoint: String(endpoint || 'unknown'),
      query: String(query || '').slice(0, 200),
      credits: -amount,
      cached: Boolean(cached),
    });
    this.save();
    return { ok: true, remaining: user.credits, charged: amount };
  }

  /**
   * Add credits (top-up webhook / redeem). Idempotent when external_id is provided.
   */
  addCredits(userId, credits, { type = 'topup', provider = 'manual', amount_cents = null, external_id = null, note = '' } = {}) {
    const user = this.data.users[userId];
    if (!user) return { ok: false, reason: 'no_user' };
    const amount = Math.floor(Number(credits) || 0);
    if (amount <= 0 || amount > MAX_CREDITS_PER_GRANT) {
      return { ok: false, reason: 'invalid_credits' };
    }
    if (external_id) {
      const existing = this.data.payments.find((p) => p.external_id === external_id);
      if (existing) {
        return { ok: true, idempotent: true, credits_added: 0, remaining: user.credits };
      }
    }
    user.credits += amount;
    const now = new Date().toISOString();
    if (type === 'topup') {
      this.data.payments.push({
        id: `pay_${crypto.randomBytes(6).toString('hex')}`,
        ts: now,
        user_id: user.id,
        provider,
        amount_cents: amount_cents === null || amount_cents === undefined ? null : Number(amount_cents),
        credits: amount,
        external_id: external_id || null,
      });
    }
    this._recordUsage(user, { type, credits: amount, note: note || provider });
    this.save();
    return { ok: true, idempotent: false, credits_added: amount, remaining: user.credits };
  }

  /**
   * Redeem a code from WIND_REDEEM_CODES. Each code can be redeemed once globally.
   */
  redeem(userId, code, codesMap = new Map()) {
    const user = this.data.users[userId];
    if (!user) return { ok: false, reason: 'no_user' };
    const clean = String(code || '').trim();
    if (!clean) return { ok: false, reason: 'code_required' };
    const credits = codesMap.get(clean);
    if (!credits) return { ok: false, reason: 'invalid_code' };
    const codeHash = sha256(`wind-redeem:${clean}`);
    if (this.data.redeemed[codeHash]) return { ok: false, reason: 'already_redeemed' };
    user.credits += credits;
    this.data.redeemed[codeHash] = { user_id: user.id, ts: new Date().toISOString(), credits };
    this._recordUsage(user, { type: 'redeem', credits, note: 'redeem_code' });
    this.save();
    return { ok: true, credits_added: credits, remaining: user.credits };
  }

  getUsage(userId, limit = 20) {
    const rows = this.data.usage.filter((u) => u.user_id === userId);
    return rows.slice(-Math.max(1, Math.min(Number(limit) || 20, 100))).reverse();
  }
}
