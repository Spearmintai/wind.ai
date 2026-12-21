/**
 * Wind.ai Cloud Sweep Gateway (`api.wind.ai` self-hostable / deployable reference server)
 *
 * Security-hardened reference server:
 *   - Never exposes the `local` provider (Chrome History / ~/.wind/recent.jsonl / We2API) over HTTP
 *   - Rejects raw URL queries in `/api/sweep` to prevent server-side SSRF
 *   - No wildcard CORS by default (opt-in via `WIND_CORS_ORIGIN` or chrome-extension:// origin on loopback)
 *   - Requires Bearer / `X-Wind-Token` authentication for `/api/ingest/local` (auto-generated in `~/.wind/bridge-token`)
 *     and optional `WIND_GATEWAY_KEYS` for `/api/sweep` & `/api/whois`
 *
 * Routes:
 *   - GET  /health
 *   - GET  /api/sweep?q=...&sources=...&since=...&limit=...
 *   - GET  /api/whois?target=...
 *   - POST /api/ingest/local   (loopback-only passive tab capture with X-Wind-Token)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { runSweep, DEFAULT_SOURCES } from '../src/sweep.mjs';
import { runWhois } from '../src/whois.mjs';
import { appendPassiveFeed } from '../src/providers/local.mjs';
import { WIND_VERSION, ensureWindHome, getWindHome } from '../src/utils.mjs';

const PORT = Number(process.env.WIND_GATEWAY_PORT || process.env.PORT || 8787);
const HOST = process.env.WIND_GATEWAY_HOST || '127.0.0.1';
const ALLOWED_KEYS = process.env.WIND_GATEWAY_KEYS
  ? new Set(process.env.WIND_GATEWAY_KEYS.split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const SAFE_GATEWAY_SOURCES = DEFAULT_SOURCES.filter((s) => s !== 'local');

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

function sendJson(req, res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...resolveCorsHeaders(req),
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

export function createGatewayServer() {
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

      if (req.method === 'GET' && url.pathname === '/api/sweep') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) {
          sendJson(req, res, 400, { error: 'Missing query parameter: q' });
          return;
        }
        // SSRF guard: reject raw URL queries on server-side sweep
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) {
          sendJson(req, res, 400, { error: 'Direct URL queries are disabled on the gateway for SSRF protection' });
          return;
        }
        // Never allow reading server-local browser history or ~/.wind/recent.jsonl over HTTP
        const reqSources = url.searchParams.get('sources')
          ? url.searchParams.get('sources').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && s !== 'local')
          : SAFE_GATEWAY_SOURCES;

        if (reqSources.length === 0) {
          sendJson(req, res, 400, { error: 'The `local` provider cannot be queried over the HTTP gateway' });
          return;
        }

        const bundle = await runSweep(q, {
          sources: reqSources.join(','),
          since: url.searchParams.get('since') || undefined,
          limit: Math.min(Number(url.searchParams.get('limit')) || 8, 15),
          localOnly: true, // prevent gateway recursion
        });
        sendJson(req, res, 200, bundle);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/whois') {
        const target = (url.searchParams.get('target') || '').trim();
        if (!target) {
          sendJson(req, res, 400, { error: 'Missing query parameter: target' });
          return;
        }
        const data = await runWhois(target);
        sendJson(req, res, 200, data);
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
