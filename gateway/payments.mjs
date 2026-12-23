/**
 * Wind.ai Cloud Payments (`gateway/payments.mjs`)
 *
 * Zero-dependency payment layer for the hosted gateway:
 *   - Credit packs (public via GET /api/pricing; override with WIND_CREDIT_PACKS JSON)
 *   - Stripe Checkout Session creation (POST /api/checkout → checkout_url)
 *   - Stripe webhook signature verification (POST /api/topup with `stripe-signature`)
 *     and event → top-up extraction (`checkout.session.completed`)
 *
 * The generic HMAC webhook in gateway/server.mjs remains available for LemonSqueezy /
 * 爱发电 / WeChat Pay adapters that post `X-Wind-Signature` directly.
 */

import crypto from 'node:crypto';

export const DEFAULT_CREDIT_PACKS = [
  { id: 'starter', credits: 1000, amount_cents: 900, currency: 'usd', label: 'Starter · 1,000 credits' },
  { id: 'pro', credits: 6000, amount_cents: 4900, currency: 'usd', label: 'Pro · 6,000 credits' },
  { id: 'max', credits: 30000, amount_cents: 19900, currency: 'usd', label: 'Max · 30,000 credits' },
];

/**
 * Parse WIND_CREDIT_PACKS (JSON array or pre-parsed array) into a normalized pack list.
 */
export function parseCreditPacks(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return DEFAULT_CREDIT_PACKS.map((p) => ({ ...p }));
    }
  }
  if (!Array.isArray(list)) return DEFAULT_CREDIT_PACKS.map((p) => ({ ...p }));
  const packs = [];
  const seen = new Set();
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const id = String(p.id || '').trim();
    const credits = Math.floor(Number(p.credits));
    const amount_cents = Math.floor(Number(p.amount_cents));
    if (!id || seen.has(id)) continue;
    if (!Number.isFinite(credits) || credits <= 0 || credits > 1_000_000) continue;
    if (!Number.isFinite(amount_cents) || amount_cents < 0) continue;
    seen.add(id);
    packs.push({
      id,
      credits,
      amount_cents,
      currency: String(p.currency || 'usd').toLowerCase().slice(0, 8),
      label: String(p.label || `${credits.toLocaleString()} Wind credits`).slice(0, 120),
    });
  }
  return packs.length > 0 ? packs : DEFAULT_CREDIT_PACKS.map((p) => ({ ...p }));
}

/**
 * Create a Stripe Checkout Session for a credit pack.
 * Returns { id, url, provider }. Uses fetch (Node 18+ global).
 */
export async function createStripeCheckoutSession({
  secretKey,
  pack,
  user,
  successUrl,
  cancelUrl,
  apiBase = 'https://api.stripe.com',
  fetchImpl = fetch,
}) {
  if (!secretKey) throw new Error('Stripe secret key is not configured');
  if (!pack) throw new Error('Unknown credit pack');
  if (!user?.id) throw new Error('A signed-in account is required');

  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', successUrl);
  params.set('cancel_url', cancelUrl);
  params.set('client_reference_id', user.id);
  if (user.email) params.set('customer_email', user.email);
  params.set('line_items[0][quantity]', '1');
  params.set('line_items[0][price_data][currency]', pack.currency);
  params.set('line_items[0][price_data][unit_amount]', String(pack.amount_cents));
  params.set('line_items[0][price_data][product_data][name]', pack.label || `Wind.ai credits · ${pack.credits}`);
  params.set('metadata[user_id]', user.id);
  params.set('metadata[credits]', String(pack.credits));
  params.set('metadata[pack_id]', pack.id);

  const res = await fetchImpl(`${apiBase}/v1/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Stripe checkout failed: ${msg}`);
  }
  if (!data?.url) throw new Error('Stripe checkout session returned no URL');
  return { id: data.id || null, url: data.url, provider: 'stripe' };
}

/**
 * Verify a Stripe webhook signature header: `t=<unix>,v1=<hex>[,v1=...]`.
 * Signature payload is `${t}.${rawBody}` HMAC-SHA256 with the endpoint secret.
 */
export function verifyStripeSignature(rawBody, header, secret, { toleranceSec = 300, nowSec = null } = {}) {
  if (!secret) return false;
  const parts = String(header || '').split(',').map((s) => s.trim()).filter(Boolean);
  let timestamp = null;
  const signatures = [];
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx);
    const v = part.slice(idx + 1);
    if (k === 't') timestamp = Number(v);
    else if (k === 'v1') signatures.push(v);
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0 || signatures.length === 0) return false;
  const now = nowSec === null ? Math.floor(Date.now() / 1000) : nowSec;
  if (Math.abs(now - timestamp) > toleranceSec) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  for (const sig of signatures) {
    const sigBuf = Buffer.from(sig, 'utf8');
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

/**
 * Build a valid `stripe-signature` header (used by tests and local simulators).
 */
export function signStripeWebhook(rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

/**
 * Extract a top-up instruction from a Stripe event.
 * Returns { user_id, credits, amount_cents, currency, provider, external_id } or null.
 */
export function extractStripeTopup(event) {
  if (!event || typeof event !== 'object') return null;
  if (event.type !== 'checkout.session.completed') return null;
  const obj = event.data?.object || {};
  const userId = obj.metadata?.user_id || obj.client_reference_id || null;
  const credits = Math.floor(Number(obj.metadata?.credits));
  if (!userId || !Number.isFinite(credits) || credits <= 0) return null;
  if (obj.payment_status && obj.payment_status !== 'paid' && obj.payment_status !== 'no_payment_required') {
    return null;
  }
  return {
    user_id: String(userId),
    credits,
    amount_cents: typeof obj.amount_total === 'number' ? obj.amount_total : null,
    currency: obj.currency || null,
    provider: 'stripe',
    external_id: event.id || obj.id || null,
  };
}
