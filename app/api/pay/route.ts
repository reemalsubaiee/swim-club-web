import crypto from 'node:crypto';
import { MAX_KIDS, SEASONS, SHIFTS, GROUPS, season as seasonOf, group as groupOf } from '@/lib/data';
import { spotsLeft, totals, unitPrice } from '@/lib/booking';
import { createCharge } from '@/lib/upayments';
import { saveBooking, type Booking } from '@/lib/store';

const SOURCES = { knet: 'knet', card: 'cc', apple: 'apple-pay' } as const;

/** POST /api/pay — validate the booking, recompute the price on the server,
    save it as pending and return the UPayments payment page link. */
export async function POST(request: Request) {
  let b: { seasonId?: string; periodId?: string; shiftId?: string; groupId?: string; names?: unknown; method?: string };
  try { b = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400 }); }

  const season = SEASONS.find(s => s.id === b.seasonId);
  const period = season?.periods.find(p => p.id === b.periodId);
  const shift = SHIFTS.find(s => s.id === b.shiftId);
  const group = GROUPS.find(g => g.id === b.groupId);
  const names = Array.isArray(b.names) ? b.names.map(n => String(n).trim()).filter(Boolean) : [];
  if (!season || !period || !shift || !group) return Response.json({ error: 'Please choose a class again.' }, { status: 400 });
  if (names.length < 1 || names.length > MAX_KIDS || names.some(n => n.length > 40) || names.length !== (b.names as unknown[]).length) {
    return Response.json({ error: 'Please check the children’s names.' }, { status: 400 });
  }
  const spots = spotsLeft(season.id, period.id, shift.id, group.id);
  if (names.length > spots) return Response.json({ error: `Only ${spots} spots left in this class.` }, { status: 409 });

  // The amount always comes from the server, never from the browser.
  const t = totals(unitPrice(group.id, season.id, period.id), names.length);
  const method = b.method && b.method in SOURCES ? b.method : 'knet';
  const orderId = `sc${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const booking: Booking = {
    orderId, seasonId: season.id, periodId: period.id, shiftId: shift.id, groupId: group.id,
    names, method, subtotal: t.subtotal, discount: t.discount, total: t.total,
    status: 'pending', createdAt: now, updatedAt: now, events: [],
  };
  await saveBooking(booking);

  const app = process.env.APP_URL ?? new URL(request.url).origin;
  const resultUrl = `${app}/booking/${orderId}`;
  try {
    const link = await createCharge({
      orderId,
      description: `${groupOf(group.id).name} · ${seasonOf(season.id).name} ${season.year} · ${names.length} ${names.length === 1 ? 'child' : 'children'}`,
      amount: t.total,
      source: SOURCES[method as keyof typeof SOURCES],
      returnUrl: resultUrl,
      cancelUrl: resultUrl,
    });
    return Response.json({ link, orderId });
  } catch (err) {
    console.error('[pay]', err);
    return Response.json({ error: 'We couldn’t reach the payment service. Please try again.' }, { status: 502 });
  }
}
