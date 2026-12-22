# Swim Club

A mobile-first booking site for a children's swimming club in Kuwait. Parents pick a season, period, time and age group, add their children (family discount: 2 children 10% off, 3 or more 15% off) and pay by KNET or card through **UPayments** (sandbox).

**Live:** https://swim-club-web.vercel.app · **Admin:** https://swim-club-web.vercel.app/admin

Built with Next.js (App Router), Supabase (Postgres, Edge Functions, Realtime, Auth, pg_cron) and the UPayments API.

---

## How a payment works

```
Parent's phone                     Supabase Edge Functions                 UPayments
──────────────                     ───────────────────────                 ─────────
Confirm booking ──choices────────▶ create-booking  → web_bookings (pending, priced by the DB)
Pay Now ──────────{ bookingId }──▶ initiate-payment → price from DB ─────▶ POST /charge
                ◀──────────────── paymentUrl ◀─────────────────────────── data.link
Hosted payment page (KNET / card) ───────────────────────────────────────▶
                                   payment-webhook ◀── signed POST ─────── webhook
                                   (verify HMAC) → paid / failed
Return page ◀── redirect ──────────────────────────────────────────────── returnUrl
   └─ shows the DB status (read-only) and updates live via Realtime
```

**Rules the design enforces**

- **The browser never sends a price.** Pay Now sends only the booking ID. The amount, currency (KWD) and reference (the booking ID) are worked out on the server from the catalog tables (`age_groups.weekly_price × periods.weeks × children`, minus the family discount).
- **Only the signed webhook marks a booking paid or failed.** The return URL is ignored: pasting `?status=success` or `?result=CAPTURED` changes nothing. The webhook checks `X-Signature` (HMAC-SHA256 over timestamp + POST + URL + raw body) and rejects anything older than 60 seconds.
- **The browser can't change `payment_status`.** RLS with no policies, revoked grants, and a trigger that refuses status changes from anyone but the server.

## Payment states

| `payment_status` | Meaning | Set by |
|---|---|---|
| `pending` | Booking saved, payment not started | `create-booking` |
| `awaiting_payment` | Charge created, parent is on the payment page | `initiate-payment` |
| `paid` | UPayments reported `CAPTURED` | `payment-webhook` |
| `failed` | UPayments reported a failure; reason stored in `failure_reason` | `payment-webhook` |
| `expired` | Still awaiting payment 1 hour after booking | `expire-bookings` (hourly cron) |
| `refunded` | Refunded in full by an admin | `refund-payment` |

Every change is written to `web_payment_status_audit` (who/what, role, when, detail) and broadcast live to the parent's page and the admin page.

## Failure modes handled

| Situation | What happens |
|---|---|
| Card declined | Webhook → `failed`, reason logged and stored; parent can retry the same booking |
| Checkout abandoned | Hourly job → `expired`; seats were already released after 30 minutes |
| Pay tapped twice | Button locks on the first tap; the server allows one charge per attempt and returns the same payment link to repeats (UPayments has no idempotency key) |
| Webhook sent twice / out of order | Each event is stored once; a paid booking returns 200 early and is never downgraded |

## Project structure

```
app/
  page.tsx                  booking journey: seasons → class → children → review → confirmation + Pay Now
  booking/[orderId]/        return page (read-only status, live updates, retry)
  admin/                    admin sign-in, all bookings with status badges, refunds, live updates
components/                 SeasonCard, Chips, GroupTicket, ChildStepper, DiscountBadge, PayButton, ConfirmationToast, StepHeader
lib/
  api.ts                    calls to the edge functions (no keys)
  supabaseBrowser.ts        browser client (publishable key only)
  data.ts, booking.ts       display catalog and formatting
supabase/
  functions/                edge functions (Deno) + _shared helpers
  migrations/               database schema, functions, triggers, RLS, cron
  seed/catalog.sql          seasons, periods, shifts, age groups, prices
docs/payment-gateway.md     UPayments notes: endpoints, signing, webhook payload, test cards
```

### Edge functions

| Function | Who calls it | Does |
|---|---|---|
| `create-booking` | Parent (Confirm booking) | Validates the class and seats, saves a pending booking priced by the DB |
| `initiate-payment` | Parent (Pay Now) | Takes **only** `bookingId`, creates one UPayments charge, returns `paymentUrl` |
| `payment-webhook` | UPayments | Verifies the signature, sets `paid` / `failed` (the only path to paid) |
| `booking-status` | Return page | Read-only booking lookup |
| `expire-bookings` | pg_cron, hourly | Marks old `awaiting_payment` bookings `expired` (secret from Vault) |
| `refund-payment` | Admin | Calls UPayments `/create-refund`, sets `refunded` |
| `admin-bookings` | Admin | Lists bookings in every state |

## Setup

### 1. Supabase

1. Apply the files in `supabase/migrations/` in order, then `supabase/seed/catalog.sql`.
2. Deploy the functions in `supabase/functions/` with **JWT verification off**. They're public endpoints that do their own checks: webhook signature, admin check, cron secret.
   - The functions reach the database with the project's **secret key** (`sb_secret_…`). Supabase passes it to them automatically as `SUPABASE_SECRET_KEYS`.
   - Keep at least one secret key under Project Settings → API Keys. The legacy `service_role` key is only a logged fallback, and Supabase retires legacy keys in 2027.
3. Add **Edge Function secrets**:
   - `UPAYMENTS_BASE_URL` (sandbox: `https://sandboxapi.upayments.com/api/v1`)
   - `UPAYMENTS_API_KEY`
   - `UPAYMENTS_SECRET_KEY` (the HMAC secret)

   The UPayments sandbox keys are listed on their [Test Mode page](https://developers.upayments.com/reference/test-environment-details).
4. **Authentication → Providers:** enable **Email** (used by the admin login).
5. **Make someone an admin:** create the user under Authentication → Users, then run:
   ```sql
   insert into public.web_admins (user_id) select id from auth.users where email = 'admin@example.com';
   ```

### 2. Website

Create `.env.local`. It's git-ignored, so never commit it.

```
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Then:

```bash
npm install
npm run dev        # http://localhost:3000
```

Deploy to Vercel with the same two `NEXT_PUBLIC_` variables. The site holds no secret keys: everything secret lives in Supabase Edge Function secrets.

## Testing in the sandbox

| Card | Details | Result |
|---|---|---|
| KNET `8888880000000001` | expiry `09/30`, any 4-digit PIN | Captured → `paid` |
| KNET `8888880000000001` | any other expiry | Not captured → `failed` |
| Mastercard `5123450000000008` | expiry `01/39`, CVV `100` | Approved |
| Mastercard `5123450000000008` | expiry `05/39`, CVV `100` | Declined |

No real money moves in the sandbox. More detail is in [docs/payment-gateway.md](docs/payment-gateway.md).
