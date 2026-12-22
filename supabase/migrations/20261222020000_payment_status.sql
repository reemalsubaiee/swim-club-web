-- payment_status on the website's bookings (web_bookings).
--   pending           booking saved, payment not started yet
--   awaiting_payment  initiate-payment created a charge; the parent is on the payment page
--   paid              a CAPTURED result arrived (only ever set by the server)
--   failed            a final non-CAPTURED result arrived (declined, cancelled, error)
--   expired           never paid within 30 minutes; its seats are released
-- Replaces the old 3-value `status` column (renamed, so existing rows keep their value).

alter table public.web_bookings rename column status to payment_status;
alter table public.web_bookings drop constraint web_bookings_status_check;
alter table public.web_bookings alter column payment_status set default 'pending';
alter table public.web_bookings add constraint web_bookings_payment_status_check
  check (payment_status in ('pending', 'awaiting_payment', 'paid', 'failed', 'expired'));

-- Seats: paid bookings, plus unpaid ones for the 30 minutes their payment link is valid.
create or replace function public.seats_taken(p_season text, p_period text, p_shift text, p_group text)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((select r.seats from public.reserved_seats r
                   where r.season_id = p_season and r.period_id = p_period and r.shift_id = p_shift and r.group_id = p_group), 0)
       + (select count(*)::int from public.bookings b
          where b.season_id = p_season and b.shift_id = p_shift and b.group_id = p_group
            and (b.period_id = p_period or b.period_id = 'full'))
       + (select coalesce(sum(cardinality(w.names)), 0)::int from public.web_bookings w
          where w.season_id = p_season and w.shift_id = p_shift and w.group_id = p_group
            and (w.period_id = p_period or w.period_id = 'full')
            and (w.payment_status = 'paid'
                 or (w.payment_status in ('pending', 'awaiting_payment') and w.created_at > now() - interval '30 minutes')));
$$;

-- A payment result. CAPTURED → paid (even after failed/expired: the money was taken).
-- Another FINAL result → failed. Non-final results change nothing. Paid is never downgraded.
-- Each event (track + result + final) is applied once.
create or replace function public.web_apply_payment_result(
  p_order_id text, p_source text, p_result text, p_terminal boolean,
  p_track_id text default null, p_payment_id text default null
) returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
begin
  insert into public.web_payment_events (order_id, source, result, terminal, track_id, payment_id)
  values (p_order_id, p_source, p_result, p_terminal, p_track_id, p_payment_id)
  on conflict do nothing;

  if found then
    update public.web_bookings set
      track_id       = coalesce(p_track_id, track_id),
      payment_id     = coalesce(p_payment_id, payment_id),
      result         = case when p_result = 'CAPTURED' or p_terminal then p_result else result end,
      payment_status = case when p_result = 'CAPTURED' then 'paid'
                            when p_terminal then 'failed'
                            else payment_status end,
      updated_at     = now()
    where order_id = p_order_id and payment_status <> 'paid';
  end if;

  select * into b from public.web_bookings where order_id = p_order_id;
  return b;
end;
$$;

-- Right before charging: recompute the price from today's catalog and move the booking to
-- awaiting_payment. Paid and expired bookings are returned unchanged (the caller refuses them).
create or replace function public.web_price_booking(p_order_id text)
returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
  v_q record;
begin
  select * into b from public.web_bookings where order_id = p_order_id for update;
  if not found or b.payment_status in ('paid', 'expired') then return b; end if;
  select * into v_q from public.web_quote(b.season_id, b.period_id, b.group_id, cardinality(b.names));
  update public.web_bookings
     set subtotal = v_q.subtotal, discount = v_q.discount, total = v_q.total,
         payment_status = 'awaiting_payment', updated_at = now()
   where order_id = p_order_id
  returning * into b;
  return b;
end;
$$;

-- Mark unpaid bookings older than 30 minutes as expired (their seats are already released).
-- Not scheduled yet; run it from a cron job or call it before reports.
create function public.web_expire_stale_bookings()
returns integer
language sql security invoker set search_path = ''
as $$
  with x as (
    update public.web_bookings set payment_status = 'expired', updated_at = now()
    where payment_status in ('pending', 'awaiting_payment') and created_at < now() - interval '30 minutes'
    returning 1
  ) select count(*)::int from x;
$$;

revoke execute on function public.web_expire_stale_bookings() from public, anon, authenticated;
grant execute on function public.web_expire_stale_bookings() to service_role;
