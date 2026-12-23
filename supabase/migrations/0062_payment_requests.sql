create table public.payment_requests (
  id uuid primary key,
  environment text not null default 'sandbox' check (environment = 'sandbox'),
  client text not null check (length(trim(client)) between 1 and 100),
  email varchar(254) not null default '',
  invoice varchar(40) not null default '',
  description varchar(160) not null,
  cents bigint not null check (cents between 1 and 9999999999),
  currency text not null default 'USD' check (currency = 'USD'),
  square_link_id text not null unique,
  square_order_id text not null unique,
  url text not null check (url like 'https://%'),
  status text not null default 'Pending' check (status in ('Pending', 'Paid')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check ((status = 'Paid') = (paid_at is not null))
);

create index payment_requests_recent on public.payment_requests (created_at desc, id desc);
alter table public.payment_requests enable row level security;
revoke all on public.payment_requests from public, anon, authenticated;
grant select on public.payment_requests to authenticated;
grant select, insert, update on public.payment_requests to service_role;
create policy payment_admin_read on public.payment_requests for select to authenticated
using (exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'));
