import { useMemo, useState } from "react";
import type { AppTile, ReceivablePayableRecord, Role, RpKind } from "../types";
import { Icon } from "../icons";
import {
  DEFAULT_RP_STATUSES,
  canManageApp,
  colorForStatus,
  formatCurrency,
  formatDate,
  initialOf,
  isOverdue,
  withUsedFolders,
} from "../utils";
import { Modal } from "./Modal";
import { ReceivablePayableForm } from "./ReceivablePayableForm";
import { ManageStatusesForm } from "./ManageStatusesForm";
import { DetailModal } from "./DetailModal";
import { AddMenuButton } from "./AddMenuButton";

interface Props {
  app: AppTile;
  role: Role;
  onBack: () => void;
  onUpdate: (records: ReceivablePayableRecord[]) => void;
  onUpdateStatusOptions: (options: string[]) => void;
  onUpdateFolderOptions: (options: string[]) => void;
}

const FALLBACK_TINT = { bg: "#FBEAEA", fg: "#B94A4A" };

type KindFilter = "all" | RpKind;

const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "receivable", label: "Receivable" },
  { value: "payable", label: "Payable" },
];

export function ReceivablesPayablesPage({ app, role, onBack, onUpdate, onUpdateStatusOptions, onUpdateFolderOptions }: Props) {
  const records = app.receivablesPayables ?? [];
  const statusOptions = app.statusOptions ?? DEFAULT_RP_STATUSES;
  const folderOptions = useMemo(() => withUsedFolders(app.folderOptions ?? [], records), [app.folderOptions, records]);
  const hasFolders = folderOptions.length > 0;
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReceivablePayableRecord | null>(null);
  const [viewing, setViewing] = useState<ReceivablePayableRecord | null>(null);
  const [adding, setAdding] = useState(false);
  const [addKind, setAddKind] = useState<"entry" | "folder">("entry");
  const [managingStatuses, setManagingStatuses] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canManage = canManageApp(app, role);
  const tint = app.tint ?? FALLBACK_TINT;
  const showFolders = openFolder === null && hasFolders;

  const statusUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of records) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return counts;
  }, [records]);

  const folderUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of records) {
      if (r.folder) counts[r.folder] = (counts[r.folder] ?? 0) + 1;
    }
    return counts;
  }, [records]);

  const visibleRecords = useMemo(() => {
    if (openFolder !== null) return records.filter((r) => r.folder === openFolder);
    if (hasFolders) return records.filter((r) => !r.folder);
    return records;
  }, [records, openFolder, hasFolders]);

  const totals = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    for (const r of records) {
      if (r.kind === "receivable") receivable += r.amount;
      else payable += r.amount;
    }
    return { receivable, payable };
  }, [records]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleRecords.filter((r) => {
      if (kindFilter !== "all" && r.kind !== kindFilter) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return [r.party, r.notes].some((v) => v?.toLowerCase().includes(q));
    });
  }, [visibleRecords, query, kindFilter, statusFilter]);

  function handleAddSave(record: ReceivablePayableRecord) {
    onUpdate([...records, record]);
    setAdding(false);
  }

  function handleEditSave(record: ReceivablePayableRecord) {
    onUpdate(records.map((r) => (r.id === record.id ? record : r)));
    setEditing(null);
  }

  function handleDelete(id: string) {
    onUpdate(records.filter((r) => r.id !== id));
    setConfirmDeleteId(null);
  }

  return (
    <div className="items-page">
      <button type="button" className="back-link" onClick={() => (openFolder !== null ? setOpenFolder(null) : onBack())}>
        <Icon name="arrow-left" />
        {openFolder !== null ? `Back to ${app.name}` : "Back to dashboard"}
      </button>

      <div className="items-page-head">
        <div className="badge items-page-badge" style={{ background: tint.bg, color: tint.fg }}>
          {openFolder !== null ? (
            <Icon name="folder" />
          ) : app.icon ? (
            <Icon name={app.icon} />
          ) : (
            <span className="badge-letter">{app.initial || initialOf(app.name)}</span>
          )}
        </div>
        <div>
          <h1 className="items-page-title">{openFolder !== null ? openFolder : app.name}</h1>
          {openFolder === null && app.description && <p className="items-page-desc">{app.description}</p>}
        </div>
      </div>

      <div className="rp-totals">
        <span className="rp-total rp-total--receivable">
          <span className="rp-total-label">Total receivable</span>
          <span className="rp-total-value">{formatCurrency(totals.receivable)}</span>
        </span>
        <span className="rp-total rp-total--payable">
          <span className="rp-total-label">Total payable</span>
          <span className="rp-total-value">{formatCurrency(totals.payable)}</span>
        </span>
      </div>

      <div className="items-toolbar">
        <div className="search-field">
          <Icon name="search" />
          <input
            type="text"
            placeholder="Search by customer/vendor..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="type-toggle" role="group" aria-label="Filter by type">
          {KIND_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              className={`type-btn${kindFilter === f.value ? " active" : ""}`}
              onClick={() => setKindFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select
          className="filter-select"
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All statuses</option>
          {statusOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        {canManage && (
          <button
            type="button"
            className="card-edit-btn"
            aria-label="Manage statuses"
            title="Manage statuses"
            onClick={() => setManagingStatuses(true)}
          >
            <Icon name="edit" />
          </button>
        )}
        {canManage && (
          <AddMenuButton
            itemLabel="entry"
            onSelectItem={() => {
              setAddKind("entry");
              setAdding(true);
            }}
            onSelectFolder={() => {
              setAddKind("folder");
              setAdding(true);
            }}
          />
        )}
      </div>

      {filtered.length === 0 && !(showFolders && folderOptions.length > 0) ? (
        <p className="items-empty">
          {query || statusFilter !== "all" || kindFilter !== "all"
            ? "No entries match your filters."
            : openFolder !== null
              ? "No entries in this folder yet."
              : "No entries yet."}
        </p>
      ) : (
        <div className="items-list">
          {showFolders &&
            folderOptions.map((folder) => {
              const count = folderUsageCounts[folder] ?? 0;
              return (
                <button type="button" className="items-row folder-row" key={folder} onClick={() => setOpenFolder(folder)}>
                  <span className="items-row-icon items-row-icon--folder">
                    <Icon name="folder" />
                  </span>
                  <div className="items-row-text">
                    <span className="items-row-name">{folder}</span>
                  </div>
                  <span className="items-row-kind">
                    {count} {count === 1 ? "entry" : "entries"}
                  </span>
                  <span className="folder-row-chevron" aria-hidden="true">
                    <Icon name="chevron-right" />
                  </span>
                </button>
              );
            })}
          {filtered.map((r) => {
            const overdue = isOverdue(r.dueDate);
            return (
              <div className="items-row items-row--clickable" key={r.id} onClick={() => setViewing(r)}>
                <div className="items-row-text">
                  <span className="items-row-name">{r.party}</span>
                  <span className="items-row-desc">
                    {[r.dueDate && `Due ${formatDate(r.dueDate)}`, r.notes].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <div className="items-row-meta">
                  <span className={`items-row-kind${overdue ? " task-overdue" : ""}`}>{formatCurrency(r.amount)}</span>
                  <div className="items-row-meta-badges">
                    <span className={`rp-kind-pill rp-kind-pill--${r.kind}`}>
                      {r.kind === "receivable" ? "Receivable" : "Payable"}
                    </span>
                    <span
                      className="status-pill"
                      style={{
                        background: colorForStatus(statusOptions, r.status).bg,
                        color: colorForStatus(statusOptions, r.status).fg,
                      }}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <div
                    className={`items-row-manage${confirmDeleteId === r.id ? " items-row-manage--active" : ""}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="icon-btn-sm"
                      aria-label={`Edit ${r.party}`}
                      onClick={() => setEditing(r)}
                    >
                      <Icon name="edit" />
                    </button>
                    {confirmDeleteId === r.id ? (
                      <span className="confirm-delete">
                        <button type="button" className="btn-danger-sm" onClick={() => handleDelete(r.id)}>
                          Delete
                        </button>
                        <button type="button" className="btn-secondary-sm" onClick={() => setConfirmDeleteId(null)}>
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn-sm icon-btn-danger"
                        aria-label={`Delete ${r.party}`}
                        onClick={() => setConfirmDeleteId(r.id)}
                      >
                        <Icon name="trash" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title={addKind === "entry" ? "Add entry" : "Manage folders"}>
        {addKind === "entry" ? (
          <ReceivablePayableForm
            statusOptions={statusOptions}
            folderOptions={hasFolders ? folderOptions : undefined}
            defaultFolder={openFolder ?? undefined}
            onSave={handleAddSave}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <ManageStatusesForm
            statuses={folderOptions}
            usageCounts={folderUsageCounts}
            minCount={0}
            itemLabel="folder"
            placeholder="e.g. Vendor Name"
            onSave={(next) => {
              onUpdateFolderOptions(next);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        )}
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit entry">
        {editing && (
          <ReceivablePayableForm
            initial={editing}
            statusOptions={statusOptions}
            folderOptions={hasFolders ? folderOptions : undefined}
            onSave={handleEditSave}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>

      <DetailModal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.party ?? "Entry"}
        fields={[
          { label: "Folder", value: viewing?.folder },
          { label: "Type", value: viewing?.kind === "receivable" ? "Receivable" : "Payable" },
          { label: "Amount", value: viewing?.amount != null ? formatCurrency(viewing.amount) : undefined },
          { label: "Status", value: viewing?.status },
          { label: "Due date", value: viewing?.dueDate ? formatDate(viewing.dueDate) : undefined },
          { label: "Created", value: viewing?.createdAt ? formatDate(viewing.createdAt) : undefined },
          { label: "Notes", value: viewing?.notes },
        ]}
        onEdit={
          canManage && viewing
            ? () => {
                setEditing(viewing);
                setViewing(null);
              }
            : undefined
        }
      />

      <Modal open={managingStatuses} onClose={() => setManagingStatuses(false)} title="Manage statuses">
        <ManageStatusesForm
          statuses={statusOptions}
          usageCounts={statusUsageCounts}
          onSave={(next) => {
            onUpdateStatusOptions(next);
            setManagingStatuses(false);
          }}
          onCancel={() => setManagingStatuses(false)}
        />
      </Modal>
    </div>
  );
}
