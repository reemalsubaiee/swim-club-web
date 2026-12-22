// Shared HTTP helpers for the Swim Club edge functions.

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Where UPayments sends the parent back to. Only our own sites are allowed;
    anything else falls back to the live site (APP_URL secret, or the default). */
const LIVE_SITE = Deno.env.get('APP_URL') ?? 'https://swim-club-web.vercel.app';
const ALLOWED = [LIVE_SITE, 'http://localhost:3000'];
export function siteFor(req: Request): string {
  const origin = req.headers.get('origin') ?? '';
  return ALLOWED.includes(origin) ? origin : LIVE_SITE;
}

/** Booking ids look like "sc" + 14 hex characters. Anything else is rejected before touching the database. */
export const isBookingId = (v: unknown): v is string => typeof v === 'string' && /^sc[0-9a-z]{6,30}$/.test(v);
