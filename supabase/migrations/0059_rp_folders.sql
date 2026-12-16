-- Receivables/Payables already uses apps.status_options for its own
-- workflow statuses (Pending/Paid/Overdue etc, managed via
-- ManageStatusesForm) -- unlike invoices/purchase orders/receipts, which
-- have no separate per-record status concept and so reuse status_options
-- to store folder names instead. Folders here need their own column.
alter table apps add column folder_options text[];

alter table receivables_payables add column folder text;
