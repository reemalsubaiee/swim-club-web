// GET ?bookingId=…  →  { booking }
// READ-ONLY. Used by the return page to show the booking. It never changes payment_status:
// whatever the redirect URL says (?result=CAPTURED, ?status=success, any track_id) is ignored.
// The signed webhook from UPayments is the ONLY thing that marks a booking paid or failed.
import { cors, isBookingId, json } from '../_shared/http.ts';
import { getBooking, publicBooking } from '../_shared/db.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const id = new URL(req.url).searchParams.get('bookingId');
  if (!isBookingId(id)) return json({ error: 'Missing or invalid booking ID.' }, 400);
  const b = await getBooking(id);
  if (!b) return json({ error: 'Booking not found.' }, 404);
  return json({ booking: publicBooking(b) });
});
