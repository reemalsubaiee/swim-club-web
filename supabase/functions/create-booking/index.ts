// POST { seasonId, periodId, shiftId, groupId, names }  →  { booking }
// Saves a pending booking. The database checks the class exists and has room,
// and works out the price from the catalog (web_create_booking). No price is accepted here.
import { cors, json } from '../_shared/http.ts';
import { db, publicBooking, type BookingRow } from '../_shared/db.ts';

const ID = /^[a-z0-9]{1,10}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const b = await req.json().catch(() => null);
  const ids = [b?.seasonId, b?.periodId, b?.shiftId, b?.groupId];
  if (!ids.every(v => typeof v === 'string' && ID.test(v))) return json({ error: 'Please choose a class again.' }, 400);
  if (!Array.isArray(b.names) || !b.names.every((n: unknown) => typeof n === 'string')) return json({ error: 'Please check the children’s names.' }, 400);

  const { data, error } = await db.rpc('web_create_booking', {
    p_season: b.seasonId, p_period: b.periodId, p_shift: b.shiftId, p_group: b.groupId, p_names: b.names,
  });
  if (error) {
    const m = error.message;
    if (m.startsWith('not_enough_spots:')) {
      const left = Number(m.split(':')[1]);
      return json({ error: left === 0 ? 'This class is now full.' : `Only ${left} ${left === 1 ? 'spot' : 'spots'} left in this class.` }, 409);
    }
    if (m === 'invalid_names') return json({ error: 'Please check the children’s names.' }, 400);
    if (m === 'unknown_class' || error.code === '23503') return json({ error: 'Please choose a class again.' }, 400);
    console.error('[create-booking]', m);
    return json({ error: 'We couldn’t save your booking. Please try again.' }, 500);
  }
  return json({ booking: publicBooking(data as BookingRow) }, 201);
});
