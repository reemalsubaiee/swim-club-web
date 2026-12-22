import { CAP, FULL_SAMPLE, group, periodOf } from './data';

/* ---------- formatting ---------- */
const round3 = (v: number) => Math.round(v * 1000) / 1000;
export const fmt = (v: number) => `${round3(v).toLocaleString('en', { maximumFractionDigits: 3 })} KD`;
const D = (s: string) => new Date(s + 'T00:00:00');
const fdate = (s: string) => D(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const dateRange = (a: string, b: string) => `${fdate(a)} – ${fdate(b)}`;

/* ---------- price and family discount ---------- */
/** Price of one child's place: weekly rate × weeks in the period. */
export const unitPrice = (gId: string, sId: string, pId: string) => group(gId).weekly * periodOf(sId, pId).weeks;

/** Family discount: 2 children 10% off, 3 or more 15% off. */
export const discountRate = (kids: number) => (kids >= 3 ? 0.15 : kids === 2 ? 0.1 : 0);

export function totals(unit: number, kids: number) {
  const subtotal = round3(unit * kids);
  const rate = discountRate(kids);
  const discount = round3(subtotal * rate);
  return { subtotal, rate, discount, total: round3(subtotal - discount) };
}

/* ---------- seats: CAP children per class; a full-season place needs a seat in both periods ---------- */
function sampleTaken(sId: string, pId: string, shId: string, gId: string) {
  const key = `${sId}|${pId}|${shId}|${gId}`;
  if (key in FULL_SAMPLE) return FULL_SAMPLE[key];
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 2 + (h % 6);
}
export function spotsLeft(sId: string, pId: string, shId: string, gId: string): number {
  if (pId === 'full') return Math.min(spotsLeft(sId, 'p1', shId, gId), spotsLeft(sId, 'p2', shId, gId));
  return Math.max(0, CAP - sampleTaken(sId, pId, shId, gId));
}

export const bookingRef = () => `SC-${Math.floor(1000 + Math.random() * 9000)}`;
