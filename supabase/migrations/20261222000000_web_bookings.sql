-- Swim Club website bookings + UPayments payment events.
-- Separate from the Class 2 app tables (bookings/orders need a logged-in parent; the site has no login).
-- RLS is on with NO policies: the browser (publishable key) can't read or write anything.

create table public.web_bookings (
  order_id    text primary key,
  season_id   text not null,
  period_id   text not null,
  shift_id    text not null,
  group_id    text not null,
  names       text[] not null check (cardinality(names) between 1 and 6),
  method      text not null,
  subtotal    numeric(10,3) not null,
  discount    numeric(10,3) not null default 0,
  total       numeric(10,3) not null check (total > 0.05),
  status      text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  track_id    text,
  payment_id  text,
  result      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.web_payment_events (
  id          bigint generated always as identity primary key,
  order_id    text not null references public.web_bookings (order_id) on delete cascade,
  source      text not null check (source in ('webhook', 'status-check')),
  result      text not null,
  terminal    boolean not null,
  track_id    text,
  payment_id  text,
  received_at timestamptz not null default now(),
  -- the same event (track + result + terminal) is stored once: duplicates are ignored
  unique nulls not distinct (order_id, track_id, result, terminal)
);
create index web_payment_events_order_id_idx on public.web_payment_events (order_id);

alter table public.web_bookings enable row level security;
alter table public.web_payment_events enable row level security;

-- Apply a payment result in one transaction (rules from the UPayments webhook docs):
-- a duplicate event changes nothing, a paid booking is never downgraded,
-- CAPTURED → paid, any other terminal result → failed, non-terminal → stays pending.
create function public.web_apply_payment_result(
  p_order_id text, p_source text, p_result text, p_terminal boolean,
  p_track_id text default null, p_payment_id text default null
) returns public.web_bookings
language plpgsql
security invoker
set search_path = ''
as $$
declare
  b public.web_bookings;
begin
  insert into public.web_payment_events (order_id, source, result, terminal, track_id, payment_id)
  values (p_order_id, p_source, p_result, p_terminal, p_track_id, p_payment_id)
  on conflict do nothing;

  if found then
    update public.web_bookings set
      track_id   = coalesce(p_track_id, track_id),
      payment_id = coalesce(p_payment_id, payment_id),
      result     = p_result,
      status     = case when p_result = 'CAPTURED' then 'paid'
                        when p_terminal then 'failed'
                        else status end,
      updated_at = now()
    where order_id = p_order_id and status <> 'paid';
  end if;

  select * into b from public.web_bookings where order_id = p_order_id;
  return b;
end;
$$;

revoke execute on function public.web_apply_payment_result from public, anon, authenticated;
grant execute on function public.web_apply_payment_result to service_role;
