# Payment gateway notes: UPayments (sandbox)

**Chosen:** UPayments. Its sandbox keys are printed in the public docs, so no sign-up is needed. Each docs page also has a plain `.md` version, which makes it easy to read.

Docs home: https://developers.upayments.com/reference

| | MyFatoorah | UPayments ✅ | Tap |
|---|---|---|---|
| Sandbox without sign-up | Public test token, but the full demo account must be activated by email | Yes: API key + secret printed in the docs | Example key in the docs, not confirmed to work. Real test key needs a dashboard account |
| Docs | Split across V2 and V3. Test-card table is ambiguous | One clear reference with OpenAPI | Clean, very long |

---

## 1. Sandbox / test endpoint

- Sandbox: `https://sandboxapi.upayments.com/api/v1`
- Live (later): `https://uapi.upayments.com/api/v1`
- Source: https://developers.upayments.com/reference/test-environment-details

## 2. Authentication

Every request sends these headers:

```
Authorization: Bearer <API key>
X-Timestamp:   <Unix seconds, UTC>
X-Signature:   base64( HMAC-SHA256( secretKey, timestamp + METHOD + path + body ) )
Content-Type:  application/json
Accept:        application/json
```

- `path` is the part after `/api/v1/`, for example `charge`.
- `body` is the exact JSON string you send.
- A signature is valid for **1 minute**.
- The **sandbox API key and secret** are listed on the Test Mode page linked above. Copy them into `.env.local` (never into the code):
  ```
  UPAYMENTS_BASE_URL=https://sandboxapi.upayments.com/api/v1
  UPAYMENTS_API_KEY=...       # non-whitelabel test key from the docs
  UPAYMENTS_SECRET_KEY=...    # sk_test_... from the docs
  ```
- These calls must run **on the server** (a Next.js route handler), never in the browser.

## 3. Create charge

`POST /charge`. Success returns HTTP **201**.

Required fields:

| Field | Notes |
|---|---|
| `order.id` | Your order ID, max 50 characters |
| `order.description` | e.g. "Minnows · Winter 2027 · 3 children" |
| `order.currency` | `"KWD"` |
| `order.amount` | Number with up to 3 decimals, more than 0.050 (e.g. `107.1`) |
| `language` | `"en"` or `"ar"` |
| `reference.id` | Your reference, max 35 characters (e.g. our `SC-7339`) |
| `returnUrl` | Where the parent is sent after a **successful** payment |
| `cancelUrl` | Where the parent is sent after any other result |
| `notificationUrl` | Webhook URL (see section 4) |

Optional fields:

- `customer`: `uniqueId`, `name`, `email`, `mobile`.
- `paymentGateway.src`: `knet`, `cc`, `apple-pay`, … If you leave it out, the hosted page shows every payment method.
- `paymentLinkExpiryInMinutes`: default 30.

The response holds the payment page link:

```json
{ "status": true, "message": "Payment link generated successfully",
  "data": { "link": "https://kpaytest.com.kw/kpg/PaymentHTTP.htm?param=paymentInit&trandata=..." } }
```

Redirect the parent to `data.link`.

⚠️ Sending the same charge twice creates **two** payments. Disable the Pay button after the first tap.

Source: https://developers.upayments.com/reference/addcharge

## 4. Webhook / callback

**Redirect (browser).** The parent comes back to `returnUrl` or `cancelUrl` with query parameters such as `payment_id`, `result`, `track_id`, `order_id`, `requested_order_id` and `ref`. Never trust these on their own to mark a booking paid.

**Webhook (server to server).** UPayments sends a `POST` to `notificationUrl`:

- The body is **not JSON**. It is `key=value&key=value` pairs, and the values are not URL-encoded.
- Key fields:
  - `result`: `CAPTURED`, `NOT CAPTURED`, `CANCELED`, `FAILED` or `ERROR`.
  - `isTerminalStatus`: 1 means final.
  - `track_id`, `payment_id`, `order_id`, `requested_order_id`: `requested_order_id` is our `order.id`.
  - Also `payment_method`, `transaction_date` and `trn_udf`.
- **Verify the webhook:** check the `X-Timestamp` and `X-Signature` headers.
  - The signed string is `timestamp + "POST" + notificationUrl + rawBody`.
  - Sign it with HMAC-SHA256 using the secret key, then base64-encode it.
  - Reject the webhook if the timestamp is older than 1 minute.
- **UPayments does not retry a webhook.** Always confirm the payment with `GET /get-payment-status/{track_id}` before marking a booking paid.
- The webhook cannot reach `localhost`. For local testing, use a public tunnel, or deploy a preview.

Source: https://developers.upayments.com/reference/webhook

## 5. Test cards (sandbox keys only)

| Method | Card | Expiry | Other | Result |
|---|---|---|---|---|
| KNET | `8888880000000001` | `09/30` | PIN: any 4 digits | ✅ Captured |
| KNET | `8888880000000001` | any other date | PIN: any 4 digits | ❌ Not captured |
| Mastercard | `5123450000000008` | `01/39` | CVV `100` | ✅ Approved |
| Mastercard | `5123450000000008` | `05/39` | CVV `100` | ❌ Declined |
| Mastercard | `5123450000000008` | `04/27` | CVV `100` | ❌ Expired card |

- Non-3DS Mastercard: `5111111111111118`.
- Error results by CVV: `101` gives Not processed, and `102` gives No match.
- **There are no Visa test cards** in the UPayments sandbox.
- Apple Pay and Google Pay cannot be tested with these cards.

Source: https://developers.upayments.com/reference/test-cards

---

## Built (sandbox)

| File | What it does |
|---|---|
| `lib/upayments.ts` | Signs requests (checked against the docs' test vectors), Make Charge, Get Payment Status, webhook signature check + body parser |
| `app/api/pay/route.ts` | Validates the booking, recomputes the price on the server, saves it as *pending*, returns the payment link |
| `app/api/payments/webhook/route.ts` | Raw body → signature + 60 s timestamp check (401 if bad) → applies the result → 200 |
| `app/booking/[orderId]/` | Return/cancel page: asks Get Payment Status, shows *booked*, *didn't go through* (with Try again) or *checking…* (auto-refresh) |
| `lib/store.ts` | Tiny JSON file store in `.data/` — replace with a real database before deploying |

**Receiving real webhooks.** UPayments can't reach `localhost`. To get them, put the app on a public URL (a deploy or a tunnel) and set both values in `.env.local` to that URL:
`APP_URL=https://…` and `UPAYMENTS_NOTIFICATION_URL=https://…/api/payments/webhook`.
Until then, the result page's status check confirms payments, and signed test webhooks can be sent to the local endpoint.

## How this fits the Swim Club app (original plan)

1. **Pay button.** It calls our own server route `POST /api/pay` with the booking details.
2. **Server route.** It recalculates the total on the server (including the 10% / 15% family discount). It never takes the amount from the browser. Then it signs the request, calls `POST /charge` and returns `data.link`.
3. **Payment page.** The browser goes to the UPayments page. The parent pays with KNET or a card there.
4. **Webhook.** `POST /api/payments/webhook` checks the signature, then calls get-payment-status. If the result is `CAPTURED`, the booking is marked paid.
5. **Confirmation.** `returnUrl` opens our confirmation screen, which shows the payment status checked on the server. `cancelUrl` shows "Payment didn't go through" with a Try again button.

Step 4 needs a place to save bookings, and the app has no database yet.
