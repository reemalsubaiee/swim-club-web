-- Failure reasons, hourly expiry, one payment link per booking (no double charges), refunds.

-- ---------- columns ----------
alter table public.web_bookings drop constraint web_bookings_payment_status_check;
alter table public.web_bookings add constraint web_bookings_payment_status_check
  check (payment_status in ('pending', 'awaiting_payment', 'paid', 'failed', 'expired', 'refunded'));

alter table public.web_bookings
  add column failure_reason          text,          -- last failure, e.g. "NOT CAPTURED: CANCELED"
  add column payment_link            text,          -- the UPayments link for the current attempt
  add column payment_link_at         timestamptz,   -- when that attempt was claimed
  add column gateway_refund_order_id text,          -- UPayments refund_order_id (needed to refund)
  add column refund_id               text,          -- orderId returned by Create Refund
  add column refunded_amount         numeric(10,3),
  add column refunded_at             timestamptz,
  add column refunded_by             uuid;

alter table public.web_payment_events add column failure_reason text;

-- ---------- admins (for refunds) ----------
create table public.web_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.web_admins enable row level security;   -- no policies: only the service role reads it

-- ---------- payment results ----------
-- Any failure result (NOT CAPTURED, CANCELED, FAILED, ERROR …) sets 'failed' and records why.
-- CAPTURED sets 'paid' (also after failed/expired: the money was taken). Paid and refunded are
-- never changed by a payment event. Each event (track + result + final) is applied once.
drop function public.web_apply_payment_result(text, text, text, boolean, text, text);
create function public.web_apply_payment_result(
  p_order_id text, p_source text, p_result text, p_terminal boolean,
  p_track_id text default null, p_payment_id text default null,
  p_failure_reason text default null, p_refund_order_id text default null
) returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
  v_failure boolean := p_result in ('NOT CAPTURED', 'CANCELED', 'FAILED', 'ERROR', 'DECLINED', 'VOIDED');
begin
  insert into public.web_payment_events (order_id, source, result, terminal, track_id, payment_id, failure_reason)
  values (p_order_id, p_source, p_result, p_terminal, p_track_id, p_payment_id, p_failure_reason)
  on conflict do nothing;

  if found then
    update public.web_bookings set
      track_id                = coalesce(p_track_id, track_id),
      payment_id              = coalesce(p_payment_id, payment_id),
      gateway_refund_order_id = coalesce(p_refund_order_id, gateway_refund_order_id),
      result                  = case when p_result = 'CAPTURED' or v_failure or p_terminal then p_result else result end,
      failure_reason          = case when p_result = 'CAPTURED' then null
                                     when v_failure then coalesce(p_failure_reason, p_result)
                                     else failure_reason end,
      payment_status          = case when p_result = 'CAPTURED' then 'paid'
                                     when v_failure or p_terminal then 'failed'
                                     else payment_status end,
      payment_link            = case when p_result = 'CAPTURED' or v_failure or p_terminal then null else payment_link end,
      updated_at              = now()
    where order_id = p_order_id and payment_status not in ('paid', 'refunded');
  end if;

  select * into b from public.web_bookings where order_id = p_order_id;
  return b;
end;
$$;
revoke execute on function public.web_apply_payment_result from public, anon, authenticated;
grant execute on function public.web_apply_payment_result to service_role;

-- ---------- one payment link per booking ----------
-- initiate-payment calls this first. Under a row lock it decides:
--   'reuse'  an attempt started < 25 min ago already has a link → send the parent there again
--   'busy'   another request claimed this booking < 30 s ago and is still creating the charge
--   'charge' claimed now: price recomputed from the catalog, go create ONE charge
--   'paid' / 'refunded' / 'expired' / 'missing'  nothing to pay
drop function public.web_price_booking(text);
create function public.web_begin_payment(p_order_id text)
returns table (action text, booking public.web_bookings)
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
  v_q record;
begin
  select * into b from public.web_bookings where order_id = p_order_id for update;
  if not found then return query select 'missing'::text, null::public.web_bookings; return; end if;
  if b.payment_status in ('paid', 'refunded', 'expired') then return query select b.payment_status, b; return; end if;

  if b.payment_status = 'awaiting_payment' and b.payment_link is not null and b.payment_link_at > now() - interval '25 minutes' then
    return query select 'reuse'::text, b; return;
  end if;
  if b.payment_status = 'awaiting_payment' and b.payment_link is null and b.payment_link_at > now() - interval '30 seconds' then
    return query select 'busy'::text, b; return;
  end if;

  select * into v_q from public.web_quote(b.season_id, b.period_id, b.group_id, cardinality(b.names));
  update public.web_bookings
     set subtotal = v_q.subtotal, discount = v_q.discount, total = v_q.total,
         payment_status = 'awaiting_payment', payment_link = null, payment_link_at = now(), updated_at = now()
   where order_id = p_order_id
  returning * into b;
  return query select 'charge'::text, b;
end;
$$;

create function public.web_save_payment_link(p_order_id text, p_link text)
returns void
language sql security invoker set search_path = ''
as $$
  update public.web_bookings set payment_link = p_link, updated_at = now()
  where order_id = p_order_id and payment_status = 'awaiting_payment';
$$;

-- If creating the charge failed, release the claim so the parent can try again at once.
create function public.web_release_payment_claim(p_order_id text)
returns void
language sql security invoker set search_path = ''
as $$
  update public.web_bookings set payment_link_at = null, updated_at = now()
  where order_id = p_order_id and payment_status = 'awaiting_payment' and payment_link is null;
$$;

revoke execute on function public.web_begin_payment(text) from public, anon, authenticated;
revoke execute on function public.web_save_payment_link(text, text) from public, anon, authenticated;
revoke execute on function public.web_release_payment_claim(text) from public, anon, authenticated;
grant execute on function public.web_begin_payment(text) to service_role;
grant execute on function public.web_save_payment_link(text, text) to service_role;
grant execute on function public.web_release_payment_claim(text) to service_role;

-- ---------- expiry: awaiting_payment for more than 1 hour → expired ----------
drop function public.web_expire_stale_bookings();
create function public.web_expire_stale_bookings()
returns table (order_id text)
language sql security invoker set search_path = ''
as $$
  update public.web_bookings w set payment_status = 'expired', payment_link = null, updated_at = now()
  where w.payment_status = 'awaiting_payment' and w.created_at < now() - interval '1 hour'
  returning w.order_id;
$$;
revoke execute on function public.web_expire_stale_bookings() from public, anon, authenticated;
grant execute on function public.web_expire_stale_bookings() to service_role;

-- ---------- refunds ----------
-- Claim a paid booking for refund (row lock, so two clicks can't refund twice).
create function public.web_mark_refunded(p_order_id text, p_refund_id text, p_amount numeric, p_admin uuid)
returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare b public.web_bookings;
begin
  update public.web_bookings
     set payment_status = 'refunded', refund_id = p_refund_id, refunded_amount = p_amount,
         refunded_at = now(), refunded_by = p_admin, updated_at = now()
   where order_id = p_order_id and payment_status = 'paid'
  returning * into b;
  return b;
end;
$$;
revoke execute on function public.web_mark_refunded(text, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.web_mark_refunded(text, text, numeric, uuid) to service_role;

-- The hourly job authenticates with a random secret kept in Vault (never in code).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'expire_bookings_cron_secret',
                           'Shared secret between pg_cron and the expire-bookings edge function');
create function public.web_check_cron_secret(p_secret text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets
                 where name = 'expire_bookings_cron_secret' and decrypted_secret = p_secret);
$$;
revoke execute on function public.web_check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.web_check_cron_secret(text) to service_role;
