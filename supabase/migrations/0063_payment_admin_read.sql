-- Profile visibility can depend on separate policies. Check only the caller's role.
create schema if not exists payment_private;
create function payment_private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;
revoke all on function payment_private.is_admin() from public, anon;
grant usage on schema payment_private to authenticated;
grant execute on function payment_private.is_admin() to authenticated;
alter policy payment_admin_read on public.payment_requests
  using ((select payment_private.is_admin()));
