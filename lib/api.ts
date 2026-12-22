/* Calls to the Supabase edge functions. No keys here: the functions are public endpoints
   that only ever receive choices or a booking ID, never a price. */

export const FUNCTIONS_URL =
  (process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://vpqitddjwdkrvfgfgqhw.supabase.co') + '/functions/v1';

export interface Booking {
  bookingId: string;
  seasonId: string; periodId: string; shiftId: string; groupId: string;
  names: string[];
  subtotal: number; discount: number; total: number;   // computed by the database
  paymentStatus: 'pending' | 'awaiting_payment' | 'paid' | 'failed' | 'expired' | 'refunded';
  refundedAmount: number | null; refundedAt: string | null;
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const res = await fetch(`${FUNCTIONS_URL}/${path}`, { ...init, cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error ?? 'Something went wrong. Please try again.' };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: 'You seem to be offline. Check your connection and try again.' };
  }
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Save the parent's choices as a pending booking. The server prices it. */
export const createBooking = (sel: { seasonId: string; periodId: string; shiftId: string; groupId: string; names: string[] }) =>
  call<{ booking: Booking }>('create-booking', post(sel));

/** Sends ONLY the booking ID. The edge function looks up the price and returns the payment page URL. */
export const initiatePayment = (bookingId: string) =>
  call<{ paymentUrl: string }>('initiate-payment', post({ bookingId }));

/** Read-only: the booking as the database has it. Nothing in the URL can change it —
    only the signed webhook marks a booking paid or failed. */
export const bookingStatus = (bookingId: string) =>
  call<{ booking: Booking }>(`booking-status?bookingId=${encodeURIComponent(bookingId)}`);
