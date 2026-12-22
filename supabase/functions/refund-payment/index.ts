// POST { bookingId }  (admin only)  →  { booking }
// Refunds a PAID booking in full through UPayments (POST /create-refund), then sets
// payment_status = 'refunded' and tells the parent's open confirmation page (Realtime).
// The amount is the booking's paid total from the database — never from the request.
import { cors, isBookingId, json } from '../_shared/http.ts';
import { db, getBooking, publicBooking, requireAdmin, type BookingRow } from '../_shared/db.ts';
import { createRefund, getPaymentStatus } from '../_shared/upayments.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const admin = await requireAdmin(req);
  if (!admin) return json({ error: 'Admins only. Please sign in again.' }, 401);

  const body = await req.json().catch(() => null);
  if (!isBookingId(body?.bookingId)) return json({ error: 'Missing or invalid booking ID.' }, 400);
  const b = await getBooking(body.bookingId);
  if (!b) return json({ error: 'Booking not found.' }, 404);
  if (b.payment_status === 'refunded') return json({ error: 'Already refunded.', booking: publicBooking(b) }, 409);
  if (b.payment_status !== 'paid') return json({ error: `Only paid bookings can be refunded (this one is ${b.payment_status}).` }, 409);

  // UPayments needs the payment's refund_order_id (sent in the webhook). Older bookings: look it up.
  let refundOrderId = b.gateway_refund_order_id;
  if (!refundOrderId && b.track_id) {
    try { refundOrderId = (await getPaymentStatus(b.track_id)).refund_order_id ?? null; } catch (err) { console.error('[refund-payment] status', String(err)); }
  }
  if (!refundOrderId) return json({ error: 'The payment reference needed for a refund is missing.' }, 422);

  let refund;
  try {
    refund = await createRefund({ refundOrderId, amount: Number(b.total), reference: b.order_id });
  } catch (err) {
    console.error(`[refund-payment] ${b.order_id} gateway refused:`, String(err));
    return json({ error: `UPayments refused the refund: ${String(err).replace(/^Error: /, '')}` }, 502);
  }

  const { data, error } = await db.rpc('web_mark_refunded', {
    p_order_id: b.order_id, p_refund_id: refund.orderId, p_amount: Number(b.total), p_admin: admin.id,
  });
  if (error) { console.error('[refund-payment] mark', error.message); return json({ error: 'Refund sent, but saving it failed. Check the logs.' }, 500); }
  console.log(`[refund-payment] ${b.order_id} refunded ${Number(b.total)} KWD by ${admin.email} (refund ${refund.orderId})`);
  return json({ booking: publicBooking(data as BookingRow) });
});
