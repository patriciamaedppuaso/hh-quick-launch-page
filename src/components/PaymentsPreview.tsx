import { useState, type FormEvent } from "react";
import { Icon } from "../icons";
import { Modal } from "./Modal";

if (import.meta.env.DEV) void import("./PaymentsPreview.css");

interface Payment {
  id: number;
  client: string;
  email: string;
  invoice: string;
  description: string;
  cents: number;
  status: "Pending" | "Paid";
}

const samples: Payment[] = [
  { id: 1, client: "Morgan Lee", email: "morgan@example.com", invoice: "INV-1048", description: "Equipment rental", cents: 25000, status: "Pending" },
  { id: 2, client: "Avery Davis", email: "avery@example.com", invoice: "INV-1047", description: "Delivery and setup", cents: 7550, status: "Paid" },
  { id: 3, client: "Jordan Reed", email: "jordan@example.com", invoice: "INV-1046", description: "Monthly rental", cents: 32500, status: "Paid" },
  { id: 4, client: "Casey Bell", email: "casey@example.com", invoice: "INV-1045", description: "Supply order", cents: 12495, status: "Pending" },
];
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);
const filters = ["All", "Pending", "Paid"] as const;

export function PaymentsPreview({ onBack }: { onBack: () => void }) {
  const [requests, setRequests] = useState(samples);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const [dialog, setDialog] = useState<"new" | Payment | null>(null);
  const selected = typeof dialog === "object" ? dialog : null;
  const visible = requests.filter((p) =>
    (filter === "All" || p.status === filter) &&
    [p.client, p.invoice, p.description, p.email].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  );

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "").trim();
    const request: Payment = {
      id: requests.length + 1, client: field("client"), email: field("email"),
      invoice: field("invoice"), description: field("description"),
      cents: Math.round(Number(field("amount")) * 100), status: "Pending",
    };
    setRequests([request, ...requests]);
    setQuery("");
    setFilter("All");
    setDialog(request);
  }

  return (

    <div className="items-page payments-preview">
      <button className="back-link" onClick={onBack}><Icon name="arrow-left" />Back to dashboard</button>
      <div className="items-page-head">
        <div className="badge items-page-badge" style={{ background: "#daf4e9", color: "#126143" }}>
          <Icon name="dollar" />
        </div>
        <div>
          <h1 className="items-page-title">Payments</h1>
          <p className="items-page-desc">Square preview · Use fictional data only. Requests reset on exit. No payments are collected.</p>
        </div>
      </div>
      <div className="rp-totals">
        {filters.map(status => {
          const group = requests.filter(p => status === "All" || p.status === status);
          return (
            <button key={status} className="rp-total" data-status={status}
              aria-pressed={status === filter} onClick={() => setFilter(status)}>
              <span className="rp-total-label">{status === "All" ? "All requests" : status} · {group.length}</span>
              <span className="rp-total-value">{money(group.reduce((sum, p) => sum + p.cents, 0))}</span>
            </button>
          );
        })}
      </div>
      <div className="items-toolbar">
        <div className="search-field">
          <Icon name="search" />
          <input type="search" aria-label="Search payments" placeholder="Search client or invoice" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="type-toggle" role="group" aria-label="Payment status">
          {filters.map(status => (
            <button key={status} className={filter === status ? "type-btn active" : "type-btn"}
              aria-pressed={filter === status} onClick={() => setFilter(status)}>{status}</button>
          ))}
        </div>
        <button className="btn-primary items-add-btn" onClick={() => setDialog("new")}>+ New request</button>
      </div>
      {!visible.length ? (
        <p className="items-empty" role="status">No matching requests. Try another client or invoice.</p>
      ) : (
        <div className="items-list">
          {visible.map(p => (
            <button className="items-row items-row--clickable" key={p.id} onClick={() => setDialog(p)}>
              <span className="items-row-text">
                <span className="items-row-name">{p.client}</span>
                <span className="items-row-desc">{[p.invoice, p.description].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="items-row-meta">
                <span className="items-row-kind">{money(p.cents)}</span>
                <span className="pay-status" data-paid={p.status === "Paid"}>{p.status}</span>
              </span>
              <span className="folder-row-chevron"><Icon name="chevron-right" /></span>
            </button>
          ))}
        </div>
      )}
      <Modal open={dialog !== null} onClose={() => setDialog(null)}
        title={selected ? "Payment details" : "New payment request"}>
        {dialog === "new" && (
          <form className="form-card pay-form" autoComplete="off" onSubmit={create}>
            <p className="form-hint">Preview only. Use fictional client and invoice details.</p>
            <label>Amount (USD)<input autoFocus name="amount" type="number" min="0.01" max="99999999.99" step="0.01" inputMode="decimal" placeholder="0.00" required /></label>
            <label>Client name<input name="client" required pattern=".*\S.*" maxLength={100} /></label>
            <label>Email (optional)<input type="email" name="email" placeholder="client@example.com" /></label>
            <label>Description<input name="description" required pattern=".*\S.*" maxLength={160} placeholder="Equipment rental" /></label>
            <label>Invoice number (optional)<input name="invoice" maxLength={40} /></label>
            <div className="form-buttons">
              <button type="button" className="btn-secondary" onClick={() => setDialog(null)}>Cancel</button>
              <button className="btn-primary">Create preview</button>
            </div>
          </form>
        )}
        {selected && (
          <div className="pay-details">
            <span className="pay-status" data-paid={selected.status === "Paid"}>{selected.status}</span>
            <h2>{money(selected.cents)}</h2>
            <p>{selected.client}<br />{selected.email}</p>
            <p>{selected.description}<br />{selected.invoice}</p>
            {selected.status === "Pending" && (
              <details>
                <summary>Preview client message</summary>
                <p>Hello {selected.client}, please pay {money(selected.cents)} for {selected.description} using the Square checkout link below.</p>
                <button disabled className="btn-primary">Pay {money(selected.cents)} with Square</button>
              </details>
            )}
            <p className="form-hint">Sample only. Square checkout and link sharing are disconnected.</p>
            <button className="btn-secondary" onClick={() => setDialog(null)}>Done</button>
          </div>
        )}
      </Modal>
    </div>
  );
}
