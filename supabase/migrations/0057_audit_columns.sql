-- Universal audit trail + soft delete, added after two separate incidents
-- this week where nobody could answer "who added/changed/removed this, and
-- when" (route_stops going missing on 11/20, requiring a full database
-- restore to recover; a second scare on 12/4 that turned out to be a stale-
-- tab visibility gap, not data loss, but exposed the same blind spot).
--
-- Columns are named row_created_at/row_created_by/row_updated_at/
-- row_updated_by/row_deleted_at/row_deleted_by -- NOT the bare names --
-- because several tables already have a plain `created_at` or `updated_at`
-- column that is an existing *business* field, not a DB audit stamp:
-- leads.created_at, tasks.created_at, receivables_payables.created_at and
-- hh_blog_posts.created_at are all user-editable "date this record
-- pertains to" values set via LeadForm.tsx/TaskForm.tsx/etc, and
-- list_items.updated_at / account_credentials.updated_at are user-facing
-- "last touched" business dates. The row_ prefix avoids colliding with or
-- silently corrupting any of those, uniformly, with no per-table
-- exceptions needed below.
--
-- Stamping is done by a single trigger (not client-side code) so it can't
-- be forgotten or spoofed: every table's RLS already requires
-- auth.role() = 'authenticated', so auth.uid() is available on every write,
-- and `profiles` already maps that uid to a name/email -- the same fallback
-- src/App.tsx uses for currentUserName (name, then email).
--
-- Soft delete: a "deleted" row becomes a row_deleted_at update instead of
-- a real DELETE, so it's always recoverable with one UPDATE instead of a
-- full project restore. Composite-primary-key child tables (lead_reps,
-- task_assignees, vehicle_inspection_defects, equipment_checklist_items,
-- read_announcements) are deliberately excluded from soft delete -- they
-- have no own id to flag individually, nobody needs to recover a single
-- deleted membership row, and once their parent is soft-deleted they just
-- become harmlessly orphaned (src/lib/db.ts's fetchAllApps never attaches
-- them to anything once the parent is filtered out). They still get
-- row_created_at for a lightweight "when was this added" signal.

create or replace function stamp_audit_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor text;
begin
  select coalesce(name, email) into actor from profiles where id = auth.uid();

  if tg_op = 'INSERT' then
    new.row_created_at := now();
    new.row_created_by := actor;
    new.row_updated_at := now();
    new.row_updated_by := actor;
    if new.row_deleted_at is not null then
      new.row_deleted_by := actor;
    end if;
    return new;
  end if;

  -- UPDATE: created_* is immutable, carried forward from the existing row.
  new.row_created_at := old.row_created_at;
  new.row_created_by := old.row_created_by;
  new.row_updated_at := now();
  new.row_updated_by := actor;

  if new.row_deleted_at is not null and old.row_deleted_at is null then
    new.row_deleted_by := actor; -- freshly soft-deleted
  elsif new.row_deleted_at is null and old.row_deleted_at is not null then
    new.row_deleted_by := null; -- restored
  end if;

  return new;
end;
$$;

-- Tier 1: full treatment (all 6 columns + trigger + soft delete).
do $$
declare
  t text;
begin
  foreach t in array array[
    'apps', 'list_items', 'contacts', 'leads', 'announcements',
    'announcement_attachments', 'tasks', 'clock_records', 'time_punches',
    'time_off_requests', 'receivables_payables', 'hh_blog_posts',
    'account_credentials', 'route_stops', 'respiratory_patients',
    'respiratory_equipment', 'printed_invoices', 'purchase_order_invoices',
    'vehicle_inspections', 'equipment_checklists', 'receipts',
    'contract_templates', 'service_contracts', 'company_signatures',
    'password_reset_requests'
  ]
  loop
    execute format(
      'alter table %I
         add column if not exists row_created_at timestamptz not null default now(),
         add column if not exists row_created_by text,
         add column if not exists row_updated_at timestamptz not null default now(),
         add column if not exists row_updated_by text,
         add column if not exists row_deleted_at timestamptz,
         add column if not exists row_deleted_by text',
      t
    );
    execute format('drop trigger if exists trg_stamp_audit on %I', t);
    execute format(
      'create trigger trg_stamp_audit before insert or update on %I for each row execute function stamp_audit_fields()',
      t
    );
  end loop;
end $$;

-- Tier 2: lightweight (created_at only, no trigger, stays hard-deleted).
do $$
declare
  t text;
begin
  foreach t in array array[
    'lead_reps', 'task_assignees', 'vehicle_inspection_defects',
    'equipment_checklist_items', 'read_announcements'
  ]
  loop
    execute format(
      'alter table %I add column if not exists row_created_at timestamptz not null default now()',
      t
    );
  end loop;
end $$;

-- The public, token-gated contract flow bypasses RLS via security definer --
-- make it respect soft-deleted service_contracts/templates too, so a
-- deleted contract's share link stops resolving instead of still working.
create or replace function get_contract_by_token(p_token text)
returns service_contracts
language sql
security definer
set search_path = public
as $$
  select * from service_contracts where share_token = p_token and row_deleted_at is null;
$$;

create or replace function submit_contract(
  p_token text,
  p_field_values jsonb,
  p_agreed boolean,
  p_signature_data_url text
)
returns service_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  result service_contracts;
begin
  update service_contracts
  set field_values = p_field_values,
      agreed = p_agreed,
      signature_data_url = p_signature_data_url,
      status = 'completed',
      signed_at = now()
  where share_token = p_token and status = 'pending' and row_deleted_at is null
  returning * into result;

  if result.id is null then
    raise exception 'This contract link is invalid or has already been submitted.';
  end if;

  return result;
end;
$$;
