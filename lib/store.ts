/* Tiny file-based booking store — SERVER ONLY, stand-in until there is a real database.
   Saves to .data/bookings.json (git-ignored). Works for local dev; on Vercel the disk
   isn't kept, so swap this for a database before deploying. */
import { promises as fs } from 'node:fs';
import path from 'node:path';

export type BookingStatus = 'pending' | 'paid' | 'failed';
export interface PaymentEvent { at: string; source: 'webhook' | 'status-check'; result: string; terminal: boolean; trackId?: string }
export interface Booking {
  orderId: string;
  seasonId: string; periodId: string; shiftId: string; groupId: string;
  names: string[]; method: string;
  subtotal: number; discount: number; total: number;
  status: BookingStatus;
  trackId?: string; paymentId?: string; result?: string;
  createdAt: string; updatedAt: string;
  events: PaymentEvent[];
}

const FILE = path.join(process.cwd(), '.data', 'bookings.json');
let queue: Promise<unknown> = Promise.resolve();

async function readAll(): Promise<Record<string, Booking>> {
  try { return JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { return {}; }
}
/** Serialise read-modify-write so two requests can't overwrite each other. */
function update<T>(fn: (all: Record<string, Booking>) => T): Promise<T> {
  const run = queue.then(async () => {
    const all = await readAll();
    const out = fn(all);
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(all, null, 2));
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

export const getBooking = async (orderId: string) => (await readAll())[orderId] ?? null;

export const saveBooking = (b: Booking) => update(all => { all[b.orderId] = b; });

/** Apply a payment result. Rules from the UPayments webhook docs:
    a paid booking is never downgraded, non-terminal events never finalise,
    and the same event (track_id + result + terminal) is applied only once. */
export function applyPaymentResult(orderId: string, e: Omit<PaymentEvent, 'at'> & { paymentId?: string }) {
  return update(all => {
    const b = all[orderId];
    if (!b) return null;
    const dup = b.events.some(x => x.trackId === e.trackId && x.result === e.result && x.terminal === e.terminal);
    if (dup) return b;
    const now = new Date().toISOString();
    b.events.push({ at: now, source: e.source, result: e.result, terminal: e.terminal, trackId: e.trackId });
    b.updatedAt = now;
    if (e.trackId) b.trackId = e.trackId;
    if (b.status === 'paid') return b;
    b.result = e.result;
    if (e.paymentId) b.paymentId = e.paymentId;
    if (e.result === 'CAPTURED') b.status = 'paid';
    else if (e.terminal) b.status = 'failed';
    return b;
  });
}
