/**
 * Wind.ai Cloud Sweep Gateway (`api.wind.ai` self-hostable / deployable reference server)
 *
 * Launch-ready & security-hardened reference server:
 *   - Never exposes the `local` provider (Chrome History / ~/.wind/recent.jsonl / We2API) over HTTP
 *   - Rejects raw URL queries in `/api/sweep` to prevent server-side SSRF
 *   - Per-IP sliding-window rate limiting (`WIND_RATE_LIMIT_PER_MIN`, default 30/min)
 *   - In-memory LRU response cache (`WIND_CACHE_TTL_MS`, default 5 min, max 500 entries)
 *   - No wildcard CORS by default (opt-in via `WIND_CORS_ORIGIN` or loopback `chrome-extension://`)
 *   - Requires loopback + `X-Wind-Token` for `/api/ingest/local` (`~/.wind/bridge-token`)
 *   - Optional `WIND_GATEWAY_KEYS` Bearer auth for `/api/sweep` & `/api/whois`
 *
 * Routes:
 *   - GET  /health
 *   - GET  /api/providers
 *   - GET  /api/sweep?q=...&sources=...&since=...&limit=...
 *   - GET  /api/whois?target=...
 *   - POST /api/ingest/local   (loopback-only passive tab capture with X-Wind-Token)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runSweep, DEFAULT_SOURCES, PROVIDERS } from '../src/sweep.mjs';
import { runWhois } from '../src/whois.mjs';
import { appendPassiveFeed } from '../src/providers/local.mjs';
import { WIND_VERSION, ensureWindHome, getWindHome } from '../src/utils.mjs';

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

export function createGatewayServer(options = {}) {
  const rateLimitPerMin = Number(options.rateLimitPerMin ?? process.env.WIND_RATE_LIMIT_PER_MIN ?? 30);
  const cacheTtlMs = Number(options.cacheTtlMs ?? process.env.WIND_CACHE_TTL_MS ?? 300_000);
  const cache = new LruCache({ maxEntries: 500, ttlMs: cacheTtlMs });
  const limiter = new RateLimiter({ maxRequests: rateLimitPerMin, windowMs: 60_000 });
  const sweepImpl = options.sweepImpl || runSweep;
  const whoisImpl = options.whoisImpl || runWhois;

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
          auth_required: Boolean(ALLOWED_KEYS),
          sources: SAFE_GATEWAY_SOURCES,
          connectors: getConnectorStatus(),
          cache_entries: cache.size,
          rate_limit_per_min: rateLimitPerMin,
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

      if (!checkApiAuth(req)) {
        sendJson(req, res, 401, { error: 'Invalid or missing Bearer token' });
        return;
      }

      // Apply per-IP rate limiting to sweep & whois endpoints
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
          sendJson(req, res, 200, cached, { ...rlHeaders, 'X-Wind-Cache': 'hit' });
          return;
        }

        const bundle = await sweepImpl(q, {
          sources: reqSources.join(','),
          since: since || undefined,
          limit,
          localOnly: true, // prevent gateway recursion
        });
        cache.set(cacheKey, bundle);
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
          sendJson(req, res, 200, cached, { ...rlHeaders, 'X-Wind-Cache': 'hit' });
          return;
        }
        const data = await whoisImpl(target);
        cache.set(cacheKey, data);
        sendJson(req, res, 200, data, { ...rlHeaders, 'X-Wind-Cache': 'miss' });
        return;
      }

      sendJson(req, res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(req, res, 500, { error: err.message });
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
