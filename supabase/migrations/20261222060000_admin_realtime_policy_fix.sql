-- The admin Realtime policy read web_admins directly, but web_admins is server-only (RLS, no
-- policies), so the check always saw zero rows and refused every admin. Ask a SECURITY DEFINER
-- function instead: it answers only "is the CURRENT user an admin?", nothing else.
create function public.web_is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.web_admins a where a.user_id = (select auth.uid()));
$$;
revoke execute on function public.web_is_admin() from public, anon;
grant execute on function public.web_is_admin() to authenticated;

drop policy "Admins receive booking status updates" on realtime.messages;
create policy "Admins receive booking status updates"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'admin:bookings' and (select public.web_is_admin()));
