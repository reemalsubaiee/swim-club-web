/* UPayments client — SERVER ONLY. Never import this from a 'use client' file:
   it reads the secret key from .env.local.
   Docs: https://developers.upayments.com/reference/hmac-authentication */
import crypto from 'node:crypto';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} in .env.local`);
  return v;
}

/** X-Signature = Base64(HMAC-SHA256(timestamp + METHOD + path + body, secret)).
    `path` is everything after /api/v1/ (e.g. "charge"); body is the exact JSON sent ('' for GET). */
export function signRequest(secret: string, timestamp: string, method: string, path: string, body: string) {
  return crypto.createHmac('sha256', secret).update(timestamp + method.toUpperCase() + path + body, 'utf8').digest('base64');
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const raw = body === undefined ? '' : JSON.stringify(body);
  const res = await fetch(`${env('UPAYMENTS_BASE_URL')}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env('UPAYMENTS_API_KEY')}`,
      'X-Timestamp': timestamp,
      'X-Signature': signRequest(env('UPAYMENTS_SECRET_KEY'), timestamp, method, path, raw),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: raw || undefined,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) {
    throw new Error(`UPayments ${method} /${path} failed (${res.status}): ${json?.message ?? 'no message'}`);
  }
  return json as T;
}

/* ---------- Make Charge: POST /charge → payment page link ---------- */
export interface ChargeInput {
  orderId: string;          // our booking id, max 50
  description: string;
  amount: number;           // KWD, up to 3 decimals, > 0.050
  source?: 'knet' | 'cc' | 'apple-pay';
  returnUrl: string;
  cancelUrl: string;
}
export async function createCharge(c: ChargeInput): Promise<string> {
  const res = await call<{ data: { link: string } }>('POST', 'charge', {
    order: { id: c.orderId, reference: c.orderId, description: c.description, currency: 'KWD', amount: Number(c.amount.toFixed(3)) },
    language: 'en',
    reference: { id: c.orderId },
    ...(c.source ? { paymentGateway: { src: c.source } } : {}),
    returnUrl: c.returnUrl,
    cancelUrl: c.cancelUrl,
    notificationUrl: env('UPAYMENTS_NOTIFICATION_URL'),
  });
  return res.data.link;
}

/* ---------- Get Payment Status: GET /get-payment-status/{track_id} ---------- */
export interface PaymentStatus { result: string; status?: string; track_id: string | null; payment_id: string | null; merchant_requested_order_id?: string; order_id?: string }
export async function getPaymentStatus(trackId: string): Promise<PaymentStatus> {
  const res = await call<{ data: { transaction: PaymentStatus } }>('GET', `get-payment-status/${encodeURIComponent(trackId)}`);
  return res.data.transaction;
}

/* ---------- Webhook: verify signature, then parse the (not URL-encoded) body ---------- */
/** X-Signature = Base64(HMAC-SHA256(X-Timestamp + "POST" + notificationUrl + rawBody)); valid for 60 s. */
export function verifyWebhook(timestamp: string | null, signature: string | null, rawBody: string): boolean {
  if (!timestamp || !signature) return false;
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 60) return false;
  const expected = crypto.createHmac('sha256', env('UPAYMENTS_SECRET_KEY'))
    .update(timestamp + 'POST' + env('UPAYMENTS_NOTIFICATION_URL') + rawBody, 'utf8').digest();
  const given = Buffer.from(signature, 'base64');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** Split on '&', then on the FIRST '=' only. Values are not URL-encoded, so no decoding. */
export function parseWebhookBody(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split('&')) {
    const i = pair.indexOf('=');
    if (i > 0) out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}
