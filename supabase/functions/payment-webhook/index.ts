// UPayments → POST here after a payment (server to server).
// 1. read the RAW body (key=value&…, not JSON, not URL-encoded)
// 2. 401 unless X-Timestamp is < 60 s old and X-Signature matches
// 3. booking already paid (or refunded)? → 200 straight away, nothing is processed again
// 4. apply the result once: CAPTURED → paid; a failure status → failed, with the reason logged and stored
// This is the ONLY path that marks a booking paid or failed. Every status change is written to
// web_payment_status_audit and broadcast live by database triggers.
import { applyResult, getBooking } from '../_shared/db.ts';
import { FAILED_RESULTS, failureReason, parseWebhookBody, verifyWebhook } from '../_shared/upayments.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  const raw = await req.text();
  if (!(await verifyWebhook(req.headers.get('x-timestamp'), req.headers.get('x-signature'), raw))) {
    console.warn('[payment-webhook] rejected: bad or expired signature');
    return new Response('invalid signature', { status: 401 });
  }
  const p = parseWebhookBody(raw);
  const id = p.requested_order_id;
  if (!id || !p.result) return new Response('missing fields', { status: 400 });

  try {
    // Idempotency, step 1: a paid booking is final — acknowledge and stop.
    const current = await getBooking(id);
    if (!current) {
      console.warn(`[payment-webhook] unknown booking ${id} (${p.result})`);
      return new Response('ok', { status: 200 });
    }
    if (current.payment_status === 'paid' || current.payment_status === 'refunded') {
      if (p.result === 'CAPTURED' && p.track_id && p.track_id !== current.track_id) {
        // A second successful attempt for an already-paid booking = the parent was charged twice.
        console.error(`[payment-webhook] DOUBLE CHARGE? ${id} already ${current.payment_status} (track ${current.track_id}), new CAPTURED track ${p.track_id} — refund it`);
      } else {
        console.log(`[payment-webhook] ${id} already ${current.payment_status}; ignored ${p.result}`);
      }
      return new Response('ok', { status: 200 });
    }

    const isFailure = FAILED_RESULTS.includes(p.result);
    const reason = isFailure ? failureReason(p.result, p.gateway_response) : undefined;
    if (isFailure) console.warn(`[payment-webhook] payment FAILED ${id}: ${reason} (track ${p.track_id}, final=${p.isTerminalStatus})`);

    // Idempotency, step 2: the database stores each event once (track + result + final) and
    // never downgrades paid — so a duplicate or out-of-order webhook changes nothing.
    const b = await applyResult(id, {
      source: 'webhook', result: p.result, terminal: p.isTerminalStatus === '1',
      trackId: p.track_id || undefined, paymentId: p.payment_id || undefined,
      failureReason: reason, refundOrderId: p.refund_order_id || undefined,
    });
    console.log(`[payment-webhook] ${id} ${p.result} final=${p.isTerminalStatus} → ${b?.payment_status}`);
  } catch (err) {
    console.error('[payment-webhook]', String(err));
    return new Response('error', { status: 500 });
  }
  return new Response('ok', { status: 200 });
});
