// POST { bookingId }  →  { paymentUrl }
// Receives ONLY a booking id. Amount, currency and reference all come from the database.
//
// No double charges: UPayments has no idempotency key ("The API has no idempotency key" —
// Go-live checklist) and the same charge request twice creates two payments. So the booking
// ID is our idempotency key: web_begin_payment locks the booking row and allows ONE charge per
// attempt. A repeat request gets the same payment link back instead of a new charge.
import { cors, isBookingId, json, siteFor } from '../_shared/http.ts';
import { db, type BookingRow } from '../_shared/db.ts';
import { createCharge } from '../_shared/upayments.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const body = await req.json().catch(() => null);
  const bookingId = body?.bookingId;
  if (!isBookingId(bookingId)) return json({ error: 'Missing or invalid booking ID.' }, 400);

  const { data, error } = await db.rpc('web_begin_payment', { p_order_id: bookingId }).single();
  if (error) { console.error('[initiate-payment] begin', error.message); return json({ error: 'Something went wrong. Please try again.' }, 500); }
  const { action, booking: b } = data as { action: string; booking: BookingRow };

  switch (action) {
    case 'missing': return json({ error: 'Booking not found.' }, 404);
    case 'paid': return json({ error: 'This booking is already paid.', paymentStatus: 'paid' }, 409);
    case 'refunded': return json({ error: 'This booking was refunded.', paymentStatus: 'refunded' }, 409);
    case 'expired': return json({ error: 'This booking has expired. Please book again.', paymentStatus: 'expired' }, 410);
    case 'busy': return json({ error: 'Your payment is already being set up. Please wait a moment.' }, 409);
    case 'reuse':
      console.log(`[initiate-payment] ${b.order_id} repeat request → same payment link (no new charge)`);
      return json({ paymentUrl: b.payment_link });
  }

  // action === 'charge': this request owns the attempt. Create exactly one charge.
  const { data: grp } = await db.from('age_groups').select('name').eq('id', b.group_id).single();
  const { data: season } = await db.from('seasons').select('name, year').eq('id', b.season_id).single();
  const kids = b.names.length;
  const returnUrl = `${siteFor(req)}/booking/${b.order_id}`;
  try {
    const paymentUrl = await createCharge({
      reference: b.order_id,                       // unique reference = the booking id
      amount: Number(b.total),                     // server-computed, KWD
      description: `${grp?.name ?? b.group_id} · ${season?.name ?? ''} ${season?.year ?? ''} · ${kids} ${kids === 1 ? 'child' : 'children'}`,
      returnUrl,
      cancelUrl: returnUrl,
    });
    await db.rpc('web_save_payment_link', { p_order_id: b.order_id, p_link: paymentUrl });
    console.log(`[initiate-payment] ${b.order_id} ${Number(b.total)} KWD → new charge`);
    return json({ paymentUrl });
  } catch (err) {
    await db.rpc('web_release_payment_claim', { p_order_id: b.order_id });
    console.error('[initiate-payment] charge', String(err));
    return json({ error: 'We couldn’t reach the payment service. Please try again.' }, 502);
  }
});
