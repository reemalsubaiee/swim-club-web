-- 1. Audit log: every payment_status change records who / what / when.
-- 2. Hard lock: only the service role (edge functions) can change payment_status.
-- 3. Realtime: every change is broadcast from the database itself — to the parent's page
--    (public topic booking:<id>) and to the admin page (private topic admin:bookings).

-- ---------- 1. audit log ----------
create table public.web_payment_status_audit (
  id          bigint generated always as identity primary key,
  order_id    text not null references public.web_bookings (order_id) on delete cascade,
  old_status  text,                       -- null when the booking was created
  new_status  text not null,
  actor       text not null,              -- who/what: create-booking, initiate-payment, webhook:CAPTURED, cron:expire-bookings, admin:<email> …
  detail      text,                       -- e.g. failure reason or refund id
  db_role     text not null default current_user,
  changed_at  timestamptz not null default now()
);
create index web_payment_status_audit_order_idx on public.web_payment_status_audit (order_id, changed_at);
alter table public.web_payment_status_audit enable row level security;   -- no policies: server only
revoke all on public.web_payment_status_audit from anon, authenticated;

-- ---------- 2. lock: anon / signed-in browsers can't write bookings at all ----------
revoke insert, update, delete, truncate on public.web_bookings from anon, authenticated;
revoke insert, update, delete, truncate on public.web_payment_events from anon, authenticated;

-- Belt and braces: even a role that somehow had UPDATE can't touch payment_status
-- unless it is the service role (edge functions) or the database owner (migrations).
create function public.web_guard_payment_status()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.payment_status is distinct from old.payment_status
     and current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'payment_status can only be changed by the server (role %)', current_user
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger web_bookings_guard_payment_status
  before update of payment_status on public.web_bookings
  for each row execute function public.web_guard_payment_status();

-- Who/what is changing the status is set per transaction by the SQL functions below
-- (set_config('app.actor', …, true)); anything else is recorded as its database role.
create function public.web_record_payment_status()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  -- the role of the API request (service_role for edge functions), else the session's role
  v_role   text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user);
  v_actor  text := coalesce(nullif(current_setting('app.actor', true), ''), 'db:' || v_role);
  v_detail text := nullif(current_setting('app.detail', true), '');
begin
  if tg_op = 'INSERT' or new.payment_status is distinct from old.payment_status then
    insert into public.web_payment_status_audit (order_id, old_status, new_status, actor, detail, db_role)
    values (new.order_id, case when tg_op = 'UPDATE' then old.payment_status end, new.payment_status, v_actor, v_detail, v_role);

    -- 3. live updates, sent by the database so every path (webhook, cron, admin) is covered.
    --    A failed broadcast must never undo the status change, so errors only warn.
    begin
      perform realtime.send(jsonb_build_object('paymentStatus', new.payment_status),
                            'status', 'booking:' || new.order_id, false);
      perform realtime.send(jsonb_build_object('bookingId', new.order_id, 'paymentStatus', new.payment_status),
                            'status', 'admin:bookings', true);
    exception when others then
      raise warning 'realtime broadcast failed for %: %', new.order_id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
create trigger web_bookings_record_payment_status
  after insert or update of payment_status on public.web_bookings
  for each row execute function public.web_record_payment_status();

-- Admin page may listen on the private topic admin:bookings; nobody else can.
create policy "Admins receive booking status updates"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'admin:bookings'
         and exists (select 1 from public.web_admins a where a.user_id = (select auth.uid())));

-- ---------- tag every status-changing function with its actor ----------
create or replace function public.web_create_booking(
  p_season text, p_period text, p_shift text, p_group text, p_names text[]
) returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare
  v_names text[];
  v_left  int;
  v_q     record;
  b       public.web_bookings;
begin
  perform set_config('app.actor', 'create-booking', true);
  v_names := array(select btrim(n) from unnest(coalesce(p_names, '{}')) as n);
  if cardinality(v_names) not between 1 and 6
     or exists (select 1 from unnest(v_names) as n where n = '' or length(n) > 40) then
    raise exception 'invalid_names';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_season || '|' || p_shift || '|' || p_group));
  select a.seats_left into v_left from public.class_availability() a
  where a.season_id = p_season and a.period_id = p_period and a.shift_id = p_shift and a.group_id = p_group;
  if v_left is null then raise exception 'unknown_class'; end if;
  if cardinality(v_names) > v_left then raise exception 'not_enough_spots:%', v_left; end if;
  select * into v_q from public.web_quote(p_season, p_period, p_group, cardinality(v_names));
  insert into public.web_bookings (order_id, season_id, period_id, shift_id, group_id, names, method, subtotal, discount, total)
  values ('sc' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 14),
          p_season, p_period, p_shift, p_group, v_names, 'upayments', v_q.subtotal, v_q.discount, v_q.total)
  returning * into b;
  return b;
end;
$$;

create or replace function public.web_apply_payment_result(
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
  perform set_config('app.actor', p_source || ':' || p_result, true);
  perform set_config('app.detail', coalesce(p_failure_reason, 'track ' || p_track_id, ''), true);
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

create or replace function public.web_begin_payment(p_order_id text)
returns table (action text, booking public.web_bookings)
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
  v_q record;
begin
  perform set_config('app.actor', 'initiate-payment', true);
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

create or replace function public.web_expire_stale_bookings()
returns table (order_id text)
language plpgsql security invoker set search_path = ''
as $$
begin
  perform set_config('app.actor', 'cron:expire-bookings', true);
  perform set_config('app.detail', 'awaiting_payment for more than 1 hour', true);
  return query
    update public.web_bookings w set payment_status = 'expired', payment_link = null, updated_at = now()
    where w.payment_status = 'awaiting_payment' and w.created_at < now() - interval '1 hour'
    returning w.order_id;
end;
$$;

create or replace function public.web_mark_refunded(p_order_id text, p_refund_id text, p_amount numeric, p_admin uuid)
returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare b public.web_bookings;
begin
  perform set_config('app.actor', 'admin:' || p_admin::text, true);   -- the admin's user id (join auth.users for the email)
  perform set_config('app.detail', 'refund ' || p_refund_id || ' · ' || p_amount || ' KWD', true);
  update public.web_bookings
     set payment_status = 'refunded', refund_id = p_refund_id, refunded_amount = p_amount,
         refunded_at = now(), refunded_by = p_admin, updated_at = now()
   where order_id = p_order_id and payment_status = 'paid'
  returning * into b;
  return b;
end;
$$;

-- Keep the earlier grants (create or replace keeps them; restated for clarity).
revoke execute on function public.web_create_booking(text, text, text, text, text[]) from public, anon, authenticated;
revoke execute on function public.web_expire_stale_bookings() from public, anon, authenticated;
grant execute on function public.web_create_booking(text, text, text, text, text[]) to service_role;
grant execute on function public.web_expire_stale_bookings() to service_role;
revoke execute on function public.web_guard_payment_status() from public, anon, authenticated;
revoke execute on function public.web_record_payment_status() from public, anon, authenticated;

-- Backfill: one 'created' audit row per existing booking, so history starts somewhere.
insert into public.web_payment_status_audit (order_id, old_status, new_status, actor, detail, changed_at)
select order_id, null, payment_status, 'backfill', 'status at the time the audit log was added', updated_at
from public.web_bookings;
