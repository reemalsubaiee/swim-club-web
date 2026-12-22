-- Prices and bookings are decided by the database, never by the browser.
-- The edge functions call these with the service role; the browser can't call them.

-- Bookings now point at the catalog, so an unknown class can't be saved.
alter table public.web_bookings
  add constraint web_bookings_period_fk foreign key (season_id, period_id) references public.periods (season_id, id),
  add constraint web_bookings_shift_fk  foreign key (shift_id) references public.shifts (id),
  add constraint web_bookings_group_fk  foreign key (group_id) references public.age_groups (id);

-- Seats: website bookings take seats too (paid ones, and pending ones for the 30 minutes
-- their payment link is valid), on top of reserved seats and the app's own bookings.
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
            and (w.status = 'paid' or (w.status = 'pending' and w.created_at > now() - interval '30 minutes')));
$$;

-- Price of a booking: weekly_price × weeks × children, minus the family discount
-- (2 children 10%, 3 or more 15%). KWD has 3 decimals.
create function public.web_quote(p_season text, p_period text, p_group text, p_kids int)
returns table (subtotal numeric, discount numeric, total numeric)
language sql stable security invoker set search_path = ''
as $$
  with q as (
    select round(g.weekly_price * p.weeks * p_kids, 3) as sub,
           case when p_kids >= 3 then 0.15 when p_kids = 2 then 0.10 else 0 end as rate
    from public.age_groups g
    join public.periods p on p.season_id = p_season and p.id = p_period
    where g.id = p_group
  )
  select sub, round(sub * rate, 3), sub - round(sub * rate, 3) from q;
$$;

-- Create a pending booking after checking the class exists and has room.
-- Errors the edge function turns into messages: invalid_names, unknown_class, not_enough_spots:<n>.
create function public.web_create_booking(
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
  v_names := array(select btrim(n) from unnest(coalesce(p_names, '{}')) as n);
  if cardinality(v_names) not between 1 and 6
     or exists (select 1 from unnest(v_names) as n where n = '' or length(n) > 40) then
    raise exception 'invalid_names';
  end if;

  -- one booking at a time per class, so two parents can't take the last seat together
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

-- Right before charging: recompute the amount from today's catalog prices and reopen a
-- failed booking for another try. A paid booking is left alone (returned unchanged).
create function public.web_price_booking(p_order_id text)
returns public.web_bookings
language plpgsql security invoker set search_path = ''
as $$
declare
  b public.web_bookings;
  v_q record;
begin
  select * into b from public.web_bookings where order_id = p_order_id for update;
  if not found or b.status = 'paid' then return b; end if;
  select * into v_q from public.web_quote(b.season_id, b.period_id, b.group_id, cardinality(b.names));
  update public.web_bookings
     set subtotal = v_q.subtotal, discount = v_q.discount, total = v_q.total,
         status = 'pending', updated_at = now()
   where order_id = p_order_id
  returning * into b;
  return b;
end;
$$;

revoke execute on function public.web_quote(text, text, text, int) from public, anon, authenticated;
revoke execute on function public.web_create_booking(text, text, text, text, text[]) from public, anon, authenticated;
revoke execute on function public.web_price_booking(text) from public, anon, authenticated;
grant execute on function public.web_quote(text, text, text, int) to service_role;
grant execute on function public.web_create_booking(text, text, text, text, text[]) to service_role;
grant execute on function public.web_price_booking(text) to service_role;
