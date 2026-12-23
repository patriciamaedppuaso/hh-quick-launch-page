-- Keep existing test requests in Sandbox, including inserts from older functions.
create table payment_private.live_admins (
  id uuid primary key references auth.users(id) on delete cascade
);
revoke all on payment_private.live_admins from public, anon, authenticated;
insert into payment_private.live_admins select id from public.profiles where role = 'admin';

create function public.can_manage_live_payments() returns boolean
language sql stable security definer set search_path = '' as $$
  select payment_private.is_admin() and exists (
    select 1 from payment_private.live_admins where id = auth.uid()
  );
$$;
revoke all on function public.can_manage_live_payments() from public, anon;
grant execute on function public.can_manage_live_payments() to authenticated;
alter policy payment_admin_read on public.payment_requests using (
  (environment = 'sandbox' and (select payment_private.is_admin()))
  or (environment = 'production' and (select public.can_manage_live_payments()))
);

alter table public.payment_requests
  drop constraint payment_requests_environment_check,
  add constraint payment_requests_environment_check check (environment in ('sandbox', 'production'));
