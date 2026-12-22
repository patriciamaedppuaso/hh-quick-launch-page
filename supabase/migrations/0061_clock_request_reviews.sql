-- The last editor in the audit columns is not necessarily the reviewer.
alter table time_off_requests add column reviewed_by text;
alter table time_punches add column edit_reviews jsonb not null default '[]';

-- AFTER INSERT skips the insert side of an upsert that resolved to an update.
create function prevent_prefilled_clock_reviews() returns trigger
language plpgsql as $$
begin
  raise exception 'A new record cannot already have a review';
end;
$$;

create trigger check_new_request after insert on time_off_requests
for each row when (new.status <> 'pending' or new.reviewed_by is not null)
execute function prevent_prefilled_clock_reviews();

create trigger check_new_punch after insert on time_punches
for each row when (new.edit_reviews <> '[]'::jsonb)
execute function prevent_prefilled_clock_reviews();

create function review_clock_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor text;
  is_admin boolean;
begin
  select coalesce(nullif(name, ''), email), role = 'admin'
    into actor, is_admin from profiles where id = auth.uid();
  new.reviewed_by := old.reviewed_by;
  if new.row_deleted_at is not null and old.row_deleted_at is null then
    if old.status <> 'pending' or new.status <> 'pending'
       or actor is distinct from old.employee_name then
      raise exception 'Only your own pending requests can be deleted';
    end if;
  elsif new.status <> old.status then
    if old.status <> 'pending' or old.row_deleted_at is not null or is_admin is not true then
      raise exception 'Only admins can review an active pending request';
    end if;
    new.reviewed_by := actor;
  end if;
  return new;
end;
$$;

create trigger review_clock_request before update on time_off_requests
for each row execute function review_clock_request();

create function review_clock_edit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor text;
  is_admin boolean;
  decision jsonb;
begin
  select coalesce(nullif(name, ''), email), role = 'admin'
    into actor, is_admin from profiles where id = auth.uid();
  if jsonb_array_length(new.edit_reviews) > jsonb_array_length(old.edit_reviews) then
    decision := new.edit_reviews -> -1;
    if is_admin is not true or old.edit_request_requested_at is null
       or new.edit_request_requested_at is not null
       or (decision->>'requestedAt')::timestamptz is distinct from old.edit_request_requested_at
       or coalesce(decision->>'status', '') not in ('approved', 'denied') then
      raise exception 'Time edit is no longer pending or reviewer is not an admin';
    end if;
    new.edit_reviews := old.edit_reviews || jsonb_build_array(
      decision || jsonb_build_object('reviewedBy', actor));
  else
    new.edit_reviews := old.edit_reviews;
    if old.edit_request_requested_at is not null and new.edit_request_requested_at is null
       and actor is distinct from old.name then
      raise exception 'Only your own pending edits can be deleted';
    end if;
  end if;
  return new;
end;
$$;

create trigger review_clock_edit before update on time_punches
for each row execute function review_clock_edit();
