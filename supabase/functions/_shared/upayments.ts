// UPayments sandbox client. Keys come from Supabase Edge Function secrets:
// UPAYMENTS_BASE_URL, UPAYMENTS_API_KEY, UPAYMENTS_SECRET_KEY.
// Docs: https://developers.upayments.com/reference/hmac-authentication

function secret(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing Edge Function secret ${name}`);
  return v;
}

const enc = new TextEncoder();
const hmacKey = () => crypto.subtle.importKey('raw', enc.encode(secret('UPAYMENTS_SECRET_KEY')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));

/** X-Signature = Base64(HMAC-SHA256(timestamp + METHOD + path + body)); path is everything after /api/v1/. */
async function sign(timestamp: string, method: string, path: string, body: string) {
  return b64(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(timestamp + method + path + body)));
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const raw = body === undefined ? '' : JSON.stringify(body);
  const res = await fetch(`${secret('UPAYMENTS_BASE_URL')}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret('UPAYMENTS_API_KEY')}`,
      'X-Timestamp': timestamp,
      'X-Signature': await sign(timestamp, method, path, raw),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: raw || undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) throw new Error(`UPayments ${method} /${path} failed (${res.status}): ${json?.message ?? 'no message'}`);
  return json as T;
}

/** Make Charge → the payment page link (data.link). */
export async function createCharge(c: { reference: string; description: string; amount: number; returnUrl: string; cancelUrl: string }) {
  const res = await call<{ data: { link: string } }>('POST', 'charge', {
    order: { id: c.reference, reference: c.reference, description: c.description, currency: 'KWD', amount: Number(c.amount.toFixed(3)) },
    language: 'en',
    reference: { id: c.reference },
    returnUrl: c.returnUrl,
    cancelUrl: c.cancelUrl,
    notificationUrl: webhookUrl(),
  });
  return res.data.link;
}

export interface PaymentStatus { result: string; status?: string; payment_id: string | null; merchant_requested_order_id?: string; refund_order_id?: string | null; error_message?: string | null }
export async function getPaymentStatus(trackId: string): Promise<PaymentStatus> {
  const res = await call<{ data: { transaction: PaymentStatus } }>('GET', `get-payment-status/${encodeURIComponent(trackId)}`);
  return res.data.transaction;
}

/** The exact notificationUrl we send — the webhook signature is computed over it. */
export const webhookUrl = () => `${Deno.env.get('SUPABASE_URL')}/functions/v1/payment-webhook`;

/** Webhook check: X-Signature = Base64(HMAC-SHA256(X-Timestamp + "POST" + notificationUrl + rawBody)), valid 60 s.
    crypto.subtle.verify compares in constant time. */
export async function verifyWebhook(timestamp: string | null, signature: string | null, rawBody: string) {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 60) return false;
  let sig: Uint8Array;
  try { sig = Uint8Array.from(atob(signature), c => c.charCodeAt(0)); } catch { return false; }
  return crypto.subtle.verify('HMAC', await hmacKey(), sig, enc.encode(timestamp + 'POST' + webhookUrl() + rawBody));
}

/** Webhook body is key=value&…, NOT URL-encoded: split on '&', then on the first '=' only. */
export function parseWebhookBody(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split('&')) {
    const i = pair.indexOf('=');
    if (i > 0) out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

export const FAILED_RESULTS = ['NOT CAPTURED', 'CANCELED', 'FAILED', 'ERROR', 'DECLINED', 'VOIDED'];

/** Human-readable failure reason from the webhook's gateway_response (a JSON string), e.g. "NOT CAPTURED: CANCELED". */
export function failureReason(result: string, gatewayResponse?: string): string {
  let detail = '';
  try {
    const g = JSON.parse(gatewayResponse || '{}');
    detail = [g.acquirerMessage, g.gatewayCode, g.responseCode].find((v) => typeof v === 'string' && v && v !== result) ?? '';
  } catch { /* not JSON: keep the result only */ }
  return (detail ? `${result}: ${detail}` : result).slice(0, 200);
}

/** Create Refund (POST /create-refund). orderId = the payment's refund_order_id. No idempotency key exists,
    but UPayments refuses refunds that would exceed the original amount, so a second full refund fails. */
export async function createRefund(r: { refundOrderId: string; amount: number; reference: string }) {
  const res = await call<{ data: { orderId: string; refundOrderId: string; refundArn?: string } }>('POST', 'create-refund', {
    orderId: r.refundOrderId, totalPrice: Number(r.amount.toFixed(3)), reference: r.reference,
  });
  return res.data;
}

/** Get Single Refund Status: has the money actually gone back yet? */
export async function checkRefund(refundId: string) {
  const res = await call<{ data: { is_refunded?: boolean; refunded_date?: string | null } }>('GET', `check-refund/${encodeURIComponent(refundId)}`);
  return res.data;
}
