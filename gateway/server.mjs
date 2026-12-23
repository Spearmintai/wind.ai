/**
 * Wind.ai Cloud Sweep Gateway (`api.wind.ai` self-hostable / deployable reference server)
 *
 * Launch-ready & security-hardened reference server:
 *   - Never exposes the `local` provider (Chrome History / ~/.wind/recent.jsonl / We2API) over HTTP
 *   - Rejects raw URL queries in `/api/sweep` to prevent server-side SSRF
 *   - Per-IP fixed-window rate limiting (`WIND_RATE_LIMIT_PER_MIN`, default 30/min)
 *   - In-memory LRU response cache (`WIND_CACHE_TTL_MS`, default 5 min, max 500 entries)
 *   - No wildcard CORS by default (opt-in via `WIND_CORS_ORIGIN` or loopback `chrome-extension://`)
 *   - Requires loopback + `X-Wind-Token` for `/api/ingest/local` (`~/.wind/bridge-token`)
 *   - Optional `WIND_GATEWAY_KEYS` static Bearer keys (operator/admin, unlimited credits)
 *   - Hosted accounts & credits (`gateway/accounts.mjs`): `POST /api/signup` issues a `wind_live_…`
 *     key + free credits; paid endpoints deduct credits and return `X-Wind-Credits-Remaining`;
 *     exhausted accounts get HTTP 402 + `topup_url`; cache hits are free.
 *     Set `WIND_REQUIRE_ACCOUNT=1` to close the gateway to anonymous callers.
 *
 * Routes:
 *   - GET  /health
 *   - GET  /api/providers
 *   - GET  /api/pricing
 *   - POST /api/signup          { email, name? } → { api_key, user, credits }
 *   - POST /api/topup           payment-provider webhook (Stripe `stripe-signature` OR generic HMAC `X-Wind-Signature`)
 *   - GET  /api/me              (account key) profile + credits + recent usage
 *   - POST /api/redeem          (account key) { code } → credits
 *   - POST /api/checkout        (account key) { pack_id } → Stripe Checkout URL
 *   - GET  /api/sweep?q=...&sources=...&since=...&limit=...   (costs credits.sweep)
 *   - GET  /api/whois?target=...                              (costs credits.whois)
 *   - GET  /api/rep?target=...                                (costs credits.rep)
 *   - POST /api/ingest/local    (loopback-only passive tab capture with X-Wind-Token)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runSweep, DEFAULT_SOURCES, PROVIDERS } from '../src/sweep.mjs';
import { runWhois } from '../src/whois.mjs';
import { runReputation } from '../src/reputation.mjs';
import { appendPassiveFeed } from '../src/providers/local.mjs';
import { WIND_VERSION, ensureWindHome, getWindHome } from '../src/utils.mjs';
import {
  AccountStore,
  DEFAULT_CREDIT_COSTS,
  DEFAULT_FREE_CREDITS,
  parseRedeemCodes,
} from './accounts.mjs';
import {
  createStripeCheckoutSession,
  extractStripeTopup,
  parseCreditPacks,
  verifyStripeSignature,
} from './payments.mjs';

const PORT = Number(process.env.WIND_GATEWAY_PORT || process.env.PORT || 8787);
const HOST = process.env.WIND_GATEWAY_HOST || '127.0.0.1';
const ALLOWED_KEYS = process.env.WIND_GATEWAY_KEYS
  ? new Set(process.env.WIND_GATEWAY_KEYS.split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const SAFE_GATEWAY_SOURCES = DEFAULT_SOURCES.filter((s) => s !== 'local');

/**
 * Simple zero-dependency in-memory LRU cache with TTL.
 */
export class LruCache {
  constructor({ maxEntries = 500, ttlMs = 300_000 } = {}) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.map = new Map();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
  }

  get size() {
    return this.map.size;
  }
}

/**
 * Simple zero-dependency per-IP fixed-window rate limiter.
 */
export class RateLimiter {
  constructor({ maxRequests = 30, windowMs = 60_000 } = {}) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(ip) {
    const now = Date.now();
    let bucket = this.buckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(ip, bucket);
    }
    bucket.count += 1;
    // Periodic bound to prevent unbounded memory growth under IP churn
    if (this.buckets.size > 5000) {
      for (const [k, v] of this.buckets.entries()) {
        if (now >= v.resetAt) this.buckets.delete(k);
      }
    }
    const remaining = Math.max(0, this.maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return {
      allowed: bucket.count <= this.maxRequests,
      remaining,
      retryAfterSec,
      limit: this.maxRequests,
    };
  }
}

export function getOrCreateBridgeToken() {
  ensureWindHome();
  const tokenPath = path.join(getWindHome(), 'bridge-token');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing.length >= 16) return existing;
  }
  const token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(tokenPath, token + '\n', { encoding: 'utf8', mode: 0o600 });
  return token;
}

function isLoopbackAddress(remoteAddress = '') {
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

function getClientIp(req) {
  if (process.env.WIND_TRUST_PROXY === '1' && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function resolveCorsHeaders(req) {
  const origin = req.headers.origin || '';
  const configured = process.env.WIND_CORS_ORIGIN || '';
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Wind-Token',
    'Access-Control-Expose-Headers':
      'X-Wind-Credits-Remaining, X-Wind-Credits-Charged, X-Wind-Cache, X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After',
  };
  if (configured) {
    headers['Access-Control-Allow-Origin'] = configured;
  } else if (origin.startsWith('chrome-extension://') && isLoopbackAddress(req.socket?.remoteAddress)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function sendJson(req, res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...resolveCorsHeaders(req),
    ...extraHeaders,
  });
  res.end(body);
}

function checkApiAuth(req) {
  if (!ALLOWED_KEYS) return true;
  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  return ALLOWED_KEYS.has(token);
}

function checkBridgeAuth(req) {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
  const expected = process.env.WIND_BRIDGE_TOKEN || getOrCreateBridgeToken();
  const provided = String(
    req.headers['x-wind-token'] ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  ).trim();
  if (!provided || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

async function readBody(req, maxBytes = 512_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function safeJsonParse(raw) {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, value: null };
  }
}

function verifyHmacSha256(rawBody, secret, signatureHeader) {
  const provided = String(signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (!provided || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getConnectorStatus() {
  return SAFE_GATEWAY_SOURCES.map((name) => {
    const mod = PROVIDERS[name];
    const configured = typeof mod?.isConfigured === 'function' ? mod.isConfigured() : true;
    return {
      name,
      enabled: configured,
      requires_auth: Boolean(mod?.requiresAuth),
    };
  });
}

function toNonNegInt(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

export function createGatewayServer(options = {}) {
  const rateLimitPerMin = Number(options.rateLimitPerMin ?? process.env.WIND_RATE_LIMIT_PER_MIN ?? 30);
  const cacheTtlMs = Number(options.cacheTtlMs ?? process.env.WIND_CACHE_TTL_MS ?? 300_000);
  const cache = new LruCache({ maxEntries: 500, ttlMs: cacheTtlMs });
  const limiter = new RateLimiter({ maxRequests: rateLimitPerMin, windowMs: 60_000 });
  const sweepImpl = options.sweepImpl || runSweep;
  const whoisImpl = options.whoisImpl || runWhois;
  const repImpl = options.repImpl || runReputation;

  // ---- Hosted accounts & credits layer ----
  const freeCredits = toNonNegInt(
    options.freeCredits ?? process.env.WIND_FREE_CREDITS ?? DEFAULT_FREE_CREDITS,
    DEFAULT_FREE_CREDITS
  );
  const costs = {
    ...DEFAULT_CREDIT_COSTS,
    ...(process.env.WIND_CREDIT_COST_SWEEP !== undefined ? { sweep: toNonNegInt(process.env.WIND_CREDIT_COST_SWEEP, DEFAULT_CREDIT_COSTS.sweep) } : {}),
    ...(process.env.WIND_CREDIT_COST_WHOIS !== undefined ? { whois: toNonNegInt(process.env.WIND_CREDIT_COST_WHOIS, DEFAULT_CREDIT_COSTS.whois) } : {}),
    ...(process.env.WIND_CREDIT_COST_REP !== undefined ? { rep: toNonNegInt(process.env.WIND_CREDIT_COST_REP, DEFAULT_CREDIT_COSTS.rep) } : {}),
    ...(options.costs || {}),
  };
  const store =
    options.accountsStore ||
    new AccountStore({
      filePath: options.accountsPath || process.env.WIND_ACCOUNTS_PATH || undefined,
      freeCredits,
      costs,
    });
  const requireAccount = Boolean(options.requireAccount ?? (process.env.WIND_REQUIRE_ACCOUNT === '1'));
  const signupDisabled = Boolean(options.signupDisabled ?? (process.env.WIND_SIGNUP_DISABLED === '1'));
  const topupUrl = options.topupUrl ?? process.env.WIND_TOPUP_URL ?? 'https://github.com/Spearmintai/wind.ai#cloud';
  const paymentWebhookSecret = options.paymentWebhookSecret ?? process.env.WIND_PAYMENT_WEBHOOK_SECRET ?? '';
  const stripeSecretKey = options.stripeSecretKey ?? process.env.WIND_STRIPE_SECRET_KEY ?? '';
  const stripeWebhookSecret = options.stripeWebhookSecret ?? process.env.WIND_STRIPE_WEBHOOK_SECRET ?? '';
  const checkoutSuccessUrl = options.checkoutSuccessUrl ?? process.env.WIND_CHECKOUT_SUCCESS_URL ?? topupUrl;
  const checkoutCancelUrl = options.checkoutCancelUrl ?? process.env.WIND_CHECKOUT_CANCEL_URL ?? topupUrl;
  const creditPacks = parseCreditPacks(options.creditPacks ?? process.env.WIND_CREDIT_PACKS ?? null);
  const checkoutImpl = options.checkoutImpl || createStripeCheckoutSession;
  const redeemCodes =
    options.redeemCodes instanceof Map
      ? options.redeemCodes
      : parseRedeemCodes(options.redeemCodes ?? process.env.WIND_REDEEM_CODES ?? '');
  const signupPerHour = Number(options.signupPerHour ?? process.env.WIND_SIGNUP_PER_HOUR ?? 10);
  const signupLimiter = new RateLimiter({ maxRequests: signupPerHour, windowMs: 3_600_000 });

  function authenticate(req) {
    const auth = req.headers.authorization || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    if (token && ALLOWED_KEYS && ALLOWED_KEYS.has(token)) {
      return { ok: true, mode: 'static', user: null };
    }
    if (token) {
      const user = store.authenticate(token);
      if (user) return { ok: true, mode: 'account', user };
      return { ok: false, error: 'Invalid API key' };
    }
    if (ALLOWED_KEYS || requireAccount) {
      return { ok: false, error: 'Missing Bearer token' };
    }
    return { ok: true, mode: 'open', user: null };
  }

  function creditHeaders(remaining, charged) {
    return {
      'X-Wind-Credits-Remaining': String(Math.max(0, remaining)),
      'X-Wind-Credits-Charged': String(Math.max(0, charged)),
    };
  }

  function sendInsufficientCredits(req, res, { required, remaining, rlHeaders }) {
    sendJson(
      req,
      res,
      402,
      {
        error: 'Insufficient credits',
        code: 'insufficient_credits',
        required_credits: required,
        credits_remaining: remaining,
        topup_url: topupUrl,
        hint: 'Top up via the topup_url, redeem a code with POST /api/redeem, or run Wind locally with your own keys.',
      },
      { ...rlHeaders, 'X-Wind-Credits-Remaining': String(Math.max(0, remaining)) }
    );
  }

  function pricingPayload() {
    return {
      ok: true,
      currency: 'credits',
      free_credits: store.freeCredits,
      costs: store.costs,
      cache_hits: 'free',
      topup_url: topupUrl,
      packs: creditPacks,
      checkout_enabled: Boolean(stripeSecretKey),
      payment_provider_configured: Boolean(paymentWebhookSecret || stripeWebhookSecret),
      redeem_enabled: redeemCodes.size > 0,
    };
  }

  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, resolveCorsHeaders(req));
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(req, res, 200, {
          ok: true,
          service: 'wind-gateway',
          version: WIND_VERSION,
          auth_required: Boolean(ALLOWED_KEYS) || requireAccount,
          sources: SAFE_GATEWAY_SOURCES,
          connectors: getConnectorStatus(),
          cache_entries: cache.size,
          rate_limit_per_min: rateLimitPerMin,
          accounts: {
            free_credits: store.freeCredits,
            costs: store.costs,
            require_account: requireAccount,
            signup_enabled: !signupDisabled,
            checkout_enabled: Boolean(stripeSecretKey),
            payment_webhook_configured: Boolean(paymentWebhookSecret || stripeWebhookSecret),
            redeem_enabled: redeemCodes.size > 0,
          },
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/providers') {
        sendJson(req, res, 200, {
          ok: true,
          connectors: getConnectorStatus(),
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/pricing') {
        sendJson(req, res, 200, pricingPayload());
        return;
      }

      // ---- Hosted account signup: issues a wind_live_… key + free credits ----
      if (req.method === 'POST' && url.pathname === '/api/signup') {
        if (signupDisabled) {
          sendJson(req, res, 403, { error: 'Signup is currently disabled on this gateway' });
          return;
        }
        const srl = signupLimiter.check(getClientIp(req));
        if (!srl.allowed) {
          sendJson(
            req,
            res,
            429,
            { error: 'Too many signups from this IP. Try again later.' },
            { 'Retry-After': String(srl.retryAfterSec) }
          );
          return;
        }
        const raw = await readBody(req, 16_000);
        const parsed = safeJsonParse(raw);
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') {
          sendJson(req, res, 400, { error: 'Expected a JSON body: { "email": "...", "name": "..." }' });
          return;
        }
        try {
          const created = store.signup({ email: parsed.value.email, name: parsed.value.name });
          sendJson(req, res, 201, {
            ok: true,
            user: created.user,
            api_key: created.api_key,
            credits: created.user.credits,
            free_credits: store.freeCredits,
            topup_url: topupUrl,
            note: 'Store this api_key now — only its hash is kept on the server.',
          });
        } catch (err) {
          if (err.code === 'email_invalid') {
            sendJson(req, res, 400, { error: err.message, code: err.code });
            return;
          }
          if (err.code === 'email_exists') {
            sendJson(req, res, 409, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
        return;
      }

      // ---- Payment-provider webhook: credits a user's account ----
      // Stripe: `stripe-signature` header + WIND_STRIPE_WEBHOOK_SECRET (event: checkout.session.completed)
      // Generic (LemonSqueezy / 爱发电 / WeChat Pay): `X-Wind-Signature` HMAC-SHA256 + WIND_PAYMENT_WEBHOOK_SECRET
      if (req.method === 'POST' && url.pathname === '/api/topup') {
        if (!paymentWebhookSecret && !stripeWebhookSecret) {
          sendJson(req, res, 503, {
            error: 'Payment webhook not configured. Set WIND_STRIPE_WEBHOOK_SECRET or WIND_PAYMENT_WEBHOOK_SECRET.',
          });
          return;
        }
        const raw = await readBody(req, 64_000);

        // Stripe webhook path
        if (stripeWebhookSecret && req.headers['stripe-signature']) {
          if (!verifyStripeSignature(raw, req.headers['stripe-signature'], stripeWebhookSecret)) {
            sendJson(req, res, 401, { error: 'Invalid Stripe signature' });
            return;
          }
          const parsedStripe = safeJsonParse(raw);
          if (!parsedStripe.ok || !parsedStripe.value) {
            sendJson(req, res, 400, { error: 'Expected JSON body' });
            return;
          }
          const topup = extractStripeTopup(parsedStripe.value);
          if (!topup) {
            // Other Stripe event types are acknowledged so Stripe stops retrying
            sendJson(req, res, 200, { ok: true, ignored: true, type: parsedStripe.value?.type || null });
            return;
          }
          const stripeUser = store.getUser(topup.user_id);
          if (!stripeUser) {
            sendJson(req, res, 404, { error: 'No matching account for Stripe metadata.user_id' });
            return;
          }
          const stripeResult = store.addCredits(stripeUser.id, topup.credits, {
            type: 'topup',
            provider: 'stripe',
            amount_cents: topup.amount_cents,
            external_id: topup.external_id,
          });
          if (!stripeResult.ok) {
            sendJson(req, res, 400, { error: `Top-up rejected: ${stripeResult.reason}` });
            return;
          }
          sendJson(req, res, 200, {
            ok: true,
            idempotent: stripeResult.idempotent,
            user_id: stripeUser.id,
            credits_added: stripeResult.credits_added,
            credits_remaining: stripeResult.remaining,
          });
          return;
        }

        // Generic HMAC webhook path
        if (!paymentWebhookSecret) {
          sendJson(req, res, 401, { error: 'Missing Stripe signature (stripe-signature)' });
          return;
        }
        if (!verifyHmacSha256(raw, paymentWebhookSecret, req.headers['x-wind-signature'])) {
          sendJson(req, res, 401, { error: 'Invalid X-Wind-Signature' });
          return;
        }
        const parsed = safeJsonParse(raw);
        const payload = parsed.ok ? parsed.value : null;
        if (!payload || typeof payload !== 'object') {
          sendJson(req, res, 400, { error: 'Expected JSON body' });
          return;
        }
        const credits = Math.floor(Number(payload.credits));
        if (!Number.isFinite(credits) || credits <= 0) {
          sendJson(req, res, 400, { error: 'credits must be a positive integer' });
          return;
        }
        if (!payload.external_id) {
          sendJson(req, res, 400, { error: 'external_id is required for idempotency' });
          return;
        }
        let user = null;
        if (payload.user_id) user = store.getUser(payload.user_id);
        else if (payload.email) user = store.findUserByEmail(payload.email);
        else if (payload.api_key_prefix) user = store.findUserByPrefix(payload.api_key_prefix);
        if (!user) {
          sendJson(req, res, 404, { error: 'No matching account for user_id / email / api_key_prefix' });
          return;
        }
        const result = store.addCredits(user.id, credits, {
          type: 'topup',
          provider: String(payload.provider || 'webhook'),
          amount_cents: payload.amount_cents ?? null,
          external_id: String(payload.external_id),
        });
        if (!result.ok) {
          sendJson(req, res, 400, { error: `Top-up rejected: ${result.reason}` });
          return;
        }
        sendJson(req, res, 200, {
          ok: true,
          idempotent: result.idempotent,
          user_id: user.id,
          credits_added: result.credits_added,
          credits_remaining: result.remaining,
        });
        return;
      }

      // Passive Chrome Extension local capture endpoint (loopback + X-Wind-Token required)
      if (req.method === 'POST' && url.pathname === '/api/ingest/local') {
        if (!checkBridgeAuth(req)) {
          sendJson(req, res, 401, { error: 'Loopback + valid X-Wind-Token required (~/.wind/bridge-token)' });
          return;
        }
        const raw = await readBody(req);
        const payload = JSON.parse(raw);
        if (!payload.url && !payload.text) {
          sendJson(req, res, 400, { error: 'Expected url or text' });
          return;
        }
        const rec = appendPassiveFeed({
          source: payload.source || 'chrome_ext',
          kind: 'captured_page',
          title: payload.title || payload.url,
          author: payload.author || 'browser_tab',
          url: payload.url || '',
          text: payload.text || '',
          signal_role: 'user_browsing_memory',
        });
        sendJson(req, res, 200, { ok: true, id: rec.id });
        return;
      }

      // ---- API auth (static operator keys OR hosted account keys; open mode if none configured) ----
      const auth = authenticate(req);
      if (!auth.ok) {
        sendJson(req, res, 401, { error: auth.error || 'Invalid or missing Bearer token' });
        return;
      }

      // Apply per-IP rate limiting to API endpoints
      const rl = limiter.check(getClientIp(req));
      const rlHeaders = {
        'X-RateLimit-Limit': String(rl.limit),
        'X-RateLimit-Remaining': String(rl.remaining),
      };
      if (!rl.allowed) {
        sendJson(
          req,
          res,
          429,
          { error: 'Rate limit exceeded. Try again shortly or run Wind locally with your own keys.' },
          { ...rlHeaders, 'Retry-After': String(rl.retryAfterSec) }
        );
        return;
      }

      // ---- Account self-service ----
      if (req.method === 'GET' && url.pathname === '/api/me') {
        if (auth.mode !== 'account') {
          sendJson(
            req,
            res,
            400,
            { error: 'This endpoint requires a Wind account API key. Create one with POST /api/signup.' },
            rlHeaders
          );
          return;
        }
        sendJson(
          req,
          res,
          200,
          {
            ok: true,
            user: store.publicUser(auth.user),
            usage: store.getUsage(auth.user.id, 20),
            pricing: pricingPayload(),
          },
          { ...rlHeaders, 'X-Wind-Credits-Remaining': String(auth.user.credits) }
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/redeem') {
        if (auth.mode !== 'account') {
          sendJson(req, res, 400, { error: 'This endpoint requires a Wind account API key.' }, rlHeaders);
          return;
        }
        const raw = await readBody(req, 16_000);
        const parsed = safeJsonParse(raw);
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') {
          sendJson(req, res, 400, { error: 'Expected a JSON body: { "code": "..." }' }, rlHeaders);
          return;
        }
        const result = store.redeem(auth.user.id, parsed.value.code, redeemCodes);
        if (!result.ok) {
          const status = result.reason === 'already_redeemed' ? 409 : result.reason === 'invalid_code' ? 404 : 400;
          sendJson(req, res, status, { error: `Redeem failed: ${result.reason}`, code: result.reason }, rlHeaders);
          return;
        }
        sendJson(
          req,
          res,
          200,
          { ok: true, credits_added: result.credits_added, credits_remaining: result.remaining },
          { ...rlHeaders, ...creditHeaders(result.remaining, -result.credits_added) }
        );
        return;
      }

      // ---- Stripe Checkout: create a hosted payment session for a credit pack ----
      if (req.method === 'POST' && url.pathname === '/api/checkout') {
        if (auth.mode !== 'account') {
          sendJson(req, res, 400, { error: 'This endpoint requires a Wind account API key.' }, rlHeaders);
          return;
        }
        const raw = await readBody(req, 16_000);
        const parsed = safeJsonParse(raw);
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') {
          sendJson(req, res, 400, { error: 'Expected a JSON body: { "pack_id": "starter" }' }, rlHeaders);
          return;
        }
        const packId = String(parsed.value.pack_id || parsed.value.pack || '').trim();
        const pack = creditPacks.find((p) => p.id === packId) || null;
        if (!pack) {
          sendJson(req, res, 400, { error: 'Unknown pack_id', packs: creditPacks.map((p) => p.id) }, rlHeaders);
          return;
        }
        if (!stripeSecretKey) {
          sendJson(
            req,
            res,
            503,
            { error: 'Stripe checkout is not configured. Set WIND_STRIPE_SECRET_KEY on the gateway.' },
            rlHeaders
          );
          return;
        }
        try {
          const session = await checkoutImpl({
            secretKey: stripeSecretKey,
            pack,
            user: auth.user,
            successUrl: checkoutSuccessUrl,
            cancelUrl: checkoutCancelUrl,
          });
          sendJson(
            req,
            res,
            200,
            {
              ok: true,
              provider: 'stripe',
              pack,
              checkout_url: session.url,
              session_id: session.id || null,
            },
            rlHeaders
          );
        } catch (err) {
          sendJson(req, res, 502, { error: `Checkout failed: ${err.message}` }, rlHeaders);
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/sweep') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) {
          sendJson(req, res, 400, { error: 'Missing query parameter: q' }, rlHeaders);
          return;
        }
        // SSRF guard: reject raw URL queries on server-side sweep
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) {
          sendJson(req, res, 400, { error: 'Direct URL queries are disabled on the gateway for SSRF protection' }, rlHeaders);
          return;
        }
        // Never allow reading server-local browser history or ~/.wind/recent.jsonl over HTTP
        const reqSources = url.searchParams.get('sources')
          ? url.searchParams.get('sources').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && s !== 'local')
          : SAFE_GATEWAY_SOURCES;

        if (reqSources.length === 0) {
          sendJson(req, res, 400, { error: 'The `local` provider cannot be queried over the HTTP gateway' }, rlHeaders);
          return;
        }

        const since = url.searchParams.get('since') || '';
        const limit = Math.min(Number(url.searchParams.get('limit')) || 8, 15);
        const cacheKey = `sweep:${q.toLowerCase()}|${reqSources.sort().join(',')}|${since}|${limit}`;
        const cached = cache.get(cacheKey);
        if (cached) {
          if (auth.mode === 'account') {
            store.charge(auth.user.id, { endpoint: 'sweep', query: q, credits: 0, cached: true });
          }
          sendJson(req, res, 200, cached, {
            ...rlHeaders,
            'X-Wind-Cache': 'hit',
            ...(auth.mode === 'account' ? creditHeaders(auth.user.credits, 0) : {}),
          });
          return;
        }

        const cost = store.costs.sweep;
        if (auth.mode === 'account' && auth.user.credits < cost) {
          sendInsufficientCredits(req, res, { required: cost, remaining: auth.user.credits, rlHeaders });
          return;
        }

        const bundle = await sweepImpl(q, {
          sources: reqSources.join(','),
          since: since || undefined,
          limit,
          localOnly: true, // prevent gateway recursion
        });
        cache.set(cacheKey, bundle);
        if (auth.mode === 'account') {
          const charged = store.charge(auth.user.id, { endpoint: 'sweep', query: q, credits: cost });
          if (!charged.ok) {
            sendInsufficientCredits(req, res, { required: cost, remaining: charged.remaining, rlHeaders });
            return;
          }
          sendJson(req, res, 200, bundle, {
            ...rlHeaders,
            'X-Wind-Cache': 'miss',
            ...creditHeaders(charged.remaining, charged.charged),
          });
          return;
        }
        sendJson(req, res, 200, bundle, { ...rlHeaders, 'X-Wind-Cache': 'miss' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/whois') {
        const target = (url.searchParams.get('target') || '').trim();
        if (!target) {
          sendJson(req, res, 400, { error: 'Missing query parameter: target' }, rlHeaders);
          return;
        }
        const cacheKey = `whois:${target.toLowerCase()}`;
        const cached = cache.get(cacheKey);
        if (cached) {
          if (auth.mode === 'account') {
            store.charge(auth.user.id, { endpoint: 'whois', query: target, credits: 0, cached: true });
          }
          sendJson(req, res, 200, cached, {
            ...rlHeaders,
            'X-Wind-Cache': 'hit',
            ...(auth.mode === 'account' ? creditHeaders(auth.user.credits, 0) : {}),
          });
          return;
        }

        const cost = store.costs.whois;
        if (auth.mode === 'account' && auth.user.credits < cost) {
          sendInsufficientCredits(req, res, { required: cost, remaining: auth.user.credits, rlHeaders });
          return;
        }

        const data = await whoisImpl(target);
        cache.set(cacheKey, data);
        if (auth.mode === 'account') {
          const charged = store.charge(auth.user.id, { endpoint: 'whois', query: target, credits: cost });
          if (!charged.ok) {
            sendInsufficientCredits(req, res, { required: cost, remaining: charged.remaining, rlHeaders });
            return;
          }
          sendJson(req, res, 200, data, {
            ...rlHeaders,
            'X-Wind-Cache': 'miss',
            ...creditHeaders(charged.remaining, charged.charged),
          });
          return;
        }
        sendJson(req, res, 200, data, { ...rlHeaders, 'X-Wind-Cache': 'miss' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/rep') {
        const target = (url.searchParams.get('target') || '').trim();
        if (!target) {
          sendJson(req, res, 400, { error: 'Missing query parameter: target' }, rlHeaders);
          return;
        }
        const cacheKey = `rep:${target.toLowerCase()}`;
        const cached = cache.get(cacheKey);
        if (cached) {
          if (auth.mode === 'account') {
            store.charge(auth.user.id, { endpoint: 'rep', query: target, credits: 0, cached: true });
          }
          sendJson(req, res, 200, cached, {
            ...rlHeaders,
            'X-Wind-Cache': 'hit',
            ...(auth.mode === 'account' ? creditHeaders(auth.user.credits, 0) : {}),
          });
          return;
        }

        const cost = store.costs.rep;
        if (auth.mode === 'account' && auth.user.credits < cost) {
          sendInsufficientCredits(req, res, { required: cost, remaining: auth.user.credits, rlHeaders });
          return;
        }

        const data = await repImpl(target);
        cache.set(cacheKey, data);
        if (auth.mode === 'account') {
          const charged = store.charge(auth.user.id, { endpoint: 'rep', query: target, credits: cost });
          if (!charged.ok) {
            sendInsufficientCredits(req, res, { required: cost, remaining: charged.remaining, rlHeaders });
            return;
          }
          sendJson(req, res, 200, data, {
            ...rlHeaders,
            'X-Wind-Cache': 'miss',
            ...creditHeaders(charged.remaining, charged.charged),
          });
          return;
        }
        sendJson(req, res, 200, data, { ...rlHeaders, 'X-Wind-Cache': 'miss' });
        return;
      }

      sendJson(req, res, 404, { error: 'Not found' });
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 500;
      sendJson(req, res, status, { error: err.message });
    }
  });
}

const isDirectEntry = Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  const token = getOrCreateBridgeToken();
  const server = createGatewayServer();
  server.listen(PORT, HOST, () => {
    console.log(`Wind.ai Gateway v${WIND_VERSION} listening on http://${HOST}:${PORT}`);
    console.log(`Bridge token ready in ~/.wind/bridge-token (${token.slice(0, 8)}…)`);
  });
}
