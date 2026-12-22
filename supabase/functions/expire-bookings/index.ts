// Runs every hour (pg_cron → pg_net). Finds bookings still 'awaiting_payment' more than
// 1 hour after they were created and marks them 'expired' (web_expire_stale_bookings).
// Only the scheduler can call it: it must send the secret kept in Supabase Vault.
import { db } from '../_shared/db.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  const secret = req.headers.get('x-cron-secret') ?? '';
  const { data: ok } = await db.rpc('web_check_cron_secret', { p_secret: secret });
  if (!ok) return new Response('forbidden', { status: 403 });

  const { data, error } = await db.rpc('web_expire_stale_bookings');
  if (error) { console.error('[expire-bookings]', error.message); return new Response('error', { status: 500 }); }
  const ids = (data as { order_id: string }[]).map((r) => r.order_id);
  console.log(`[expire-bookings] expired ${ids.length}${ids.length ? ': ' + ids.join(', ') : ''}`);
  return Response.json({ expired: ids.length });
});
