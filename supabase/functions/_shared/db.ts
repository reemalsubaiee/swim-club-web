// Database access for the edge functions. Uses the project's SECRET key, which Supabase
// gives every edge function automatically (SUPABASE_SECRET_KEYS, a JSON map of name → key).
// It never leaves the server. The legacy service_role key (retiring in 2027) is only a
// fallback in case no secret key exists, and that fallback is logged loudly.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return key;
  } catch { /* fall through */ }
  console.error('[db] No secret key found in SUPABASE_SECRET_KEYS — falling back to the legacy service_role key');
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

export const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  serverKey(),
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export interface BookingRow {
  order_id: string; season_id: string; period_id: string; shift_id: string; group_id: string;
  names: string[]; subtotal: number | string; discount: number | string; total: number | string;
  payment_status: 'pending' | 'awaiting_payment' | 'paid' | 'failed' | 'expired' | 'refunded'; track_id: string | null; result: string | null; created_at: string;
  failure_reason: string | null; payment_link: string | null; gateway_refund_order_id: string | null;
  refund_id: string | null; refunded_amount: number | string | null; refunded_at: string | null;
}

export async function getBooking(id: string): Promise<BookingRow | null> {
  const { data, error } = await db.from('web_bookings').select('*').eq('order_id', id).maybeSingle();
  if (error) throw new Error(`getBooking: ${error.message}`);
  return data as BookingRow | null;
}

/** Record a payment result once (duplicates ignored, paid never downgraded) — see web_apply_payment_result. */
export async function applyResult(id: string, e: {
  source: 'webhook' | 'status-check'; result: string; terminal: boolean; trackId?: string; paymentId?: string;
  failureReason?: string; refundOrderId?: string;
}) {
  const { data, error } = await db.rpc('web_apply_payment_result', {
    p_order_id: id, p_source: e.source, p_result: e.result, p_terminal: e.terminal,
    p_track_id: e.trackId ?? null, p_payment_id: e.paymentId ?? null,
    p_failure_reason: e.failureReason ?? null, p_refund_order_id: e.refundOrderId ?? null,
  });
  if (error) throw new Error(`applyResult: ${error.message}`);
  return data as BookingRow | null;
}

/** What the browser is allowed to see about a booking. */
export const publicBooking = (b: BookingRow) => ({
  bookingId: b.order_id, seasonId: b.season_id, periodId: b.period_id, shiftId: b.shift_id, groupId: b.group_id,
  names: b.names, subtotal: Number(b.subtotal), discount: Number(b.discount), total: Number(b.total), paymentStatus: b.payment_status,
  refundedAmount: b.refunded_amount == null ? null : Number(b.refunded_amount), refundedAt: b.refunded_at,
});

/* Live updates: sent by the database trigger web_record_payment_status (realtime.send),
   so every path that changes payment_status is covered. Nothing to do here. */

/** Admin check for admin-only functions: a signed-in Supabase user listed in web_admins. */
export async function requireAdmin(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: row } = await db.from('web_admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return row ? { id: data.user.id, email: data.user.email } : null;
}
