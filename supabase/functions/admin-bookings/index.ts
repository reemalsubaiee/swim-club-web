// GET (admin only)  →  { bookings }  — the latest 50 bookings in every state, for the admin page.
// Live changes arrive separately on the private Realtime topic admin:bookings.
import { cors, json } from '../_shared/http.ts';
import { db, publicBooking, requireAdmin, type BookingRow } from '../_shared/db.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = await requireAdmin(req);
  if (!admin) return json({ error: 'Admins only. Please sign in with an admin account.' }, 401);

  const url = new URL(req.url);
  const one = url.searchParams.get('bookingId');
  let q = db.from('web_bookings').select('*').order('created_at', { ascending: false }).limit(50);
  if (one) q = q.eq('order_id', one);
  const { data, error } = await q;
  if (error) return json({ error: error.message }, 500);
  return json({
    admin: admin.email,
    bookings: (data as BookingRow[]).map((b) => ({ ...publicBooking(b), createdAt: b.created_at, failureReason: b.failure_reason })),
  });
});
