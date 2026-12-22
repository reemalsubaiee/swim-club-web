import { parseWebhookBody, verifyWebhook } from '@/lib/upayments';
import { applyPaymentResult } from '@/lib/store';

/** POST /api/payments/webhook — UPayments calls this server-to-server after a payment.
    1. read the RAW body (it's key=value&…, not JSON, not URL-encoded)
    2. reject if X-Timestamp is > 60 s old or X-Signature doesn't match  → 401
    3. apply the result to the booking (idempotent) and answer 200 fast.
    UPayments does not retry, so the result page also checks Get Payment Status. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyWebhook(request.headers.get('x-timestamp'), request.headers.get('x-signature'), raw)) {
    console.warn('[webhook] rejected: bad or expired signature');
    return new Response('invalid signature', { status: 401 });
  }

  const p = parseWebhookBody(raw);
  const orderId = p.requested_order_id;
  if (!orderId || !p.result) return new Response('missing fields', { status: 400 });

  const booking = await applyPaymentResult(orderId, {
    source: 'webhook',
    result: p.result,
    terminal: p.isTerminalStatus === '1',
    trackId: p.track_id || undefined,
    paymentId: p.payment_id || undefined,
  });
  console.log(`[webhook] ${orderId} ${p.result} terminal=${p.isTerminalStatus} → ${booking?.status ?? 'unknown order'}`);
  // 200 even for unknown/duplicate orders, so UPayments doesn't treat it as a failure.
  return new Response('ok', { status: 200 });
}
