import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabaseClient";
import { Icon } from "../icons";
import { Modal } from "./Modal";

import "./PaymentsPreview.css";

interface Payment {
  id: string;
  url: string;
  created_at: string;
  paid_at: string | null;
  client: string;
  email: string;
  invoice: string;
  description: string;
  cents: number;
  status: "Pending" | "Paid";
}

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);
const filters = ["All", "Pending", "Paid"] as const;

function PaymentDetails({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(payment.url);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="pay-details">
      <div className="pay-summary">
        <div>
          <span>Requested amount</span>
          <h2>{money(payment.cents)} <small>USD</small></h2>
        </div>
        <span className="pay-status" data-paid={payment.status === "Paid"}>{payment.status}</span>
      </div>
      <dl className="pay-fields">
        <dt>Client</dt><dd>{payment.client}</dd>
        <dt>Email</dt><dd>{payment.email || "Not provided"}</dd>
        <dt>Invoice number</dt><dd>{payment.invoice || "Not provided"}</dd>
        <dt>Description</dt><dd>{payment.description}</dd>
        <dt>Requested</dt><dd>{new Date(payment.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</dd>
        {payment.paid_at && <><dt>Paid</dt><dd>{new Date(payment.paid_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</dd></>}
      </dl>
      {payment.status === "Pending" && <section className="pay-checkout">
        <h3>Live Square checkout</h3>
        <div className="pay-link">
          <input aria-label="Square checkout link" readOnly value={payment.url} onFocus={e => e.target.select()} />
          <button type="button" onClick={copyLink} aria-live="polite">
            <Icon name="copy" />{copyState === "copied" ? "Copied" : "Copy"}
          </button>
        </div>
        {copyState === "failed" && <p role="alert">Select the link and copy it manually.</p>}
        <p>This link accepts real payments. Share it only with the intended client.</p>
      </section>}
      <div className="pay-actions">
        <button className="btn-secondary" onClick={onClose}>Done</button>
        {payment.status === "Pending" && <a className="btn-primary" href={payment.url} target="_blank" rel="noopener noreferrer">
          Open live checkout <Icon name="external-link" />
        </a>}
      </div>
    </div>
  );
}

export function PaymentsPreview({ onBack }: { onBack: () => void }) {
  const [locationName, setLocationName] = useState("");
  const [setupMessage, setSetupMessage] = useState("Checking Square configuration…");
  useEffect(() => {
    let active = true;
    async function checkLocation() {
      const { data, error } = await supabase.functions.invoke("square-production-link", { body: { action: "check" } });
      const details = await error?.context?.json?.().catch(() => null);
      if (!active) return;
      if (data?.location) setLocationName(data.location);
      else setSetupMessage(details?.error || "Could not verify Square. Refresh to retry.");
    }
    checkLocation().catch(() => { if (active) setSetupMessage("Could not reach Square. Refresh to retry."); });
    return () => { active = false; };
  }, []);
  const [requests, setRequests] = useState<Payment[]>([]);
  const [historyState, setHistoryState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (historyState !== "loading") return;
    const controller = new AbortController();
    async function load() {
      const rows: Payment[] = [];
      const size = 500;
      while (!controller.signal.aborted) {
        const { data, error } = await supabase.from("payment_requests")
          .select("id,url,created_at,paid_at,client,email,invoice,description,cents,status")
          .eq("environment", "production").order("created_at", { ascending: false })
          .order("id", { ascending: false }).range(rows.length, rows.length + size - 1)
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        rows.push(...data);
        if (data.length < size) break;
      }
      setRequests(rows);
      setHistoryState("ready");
    }
    load().catch(() => { if (!controller.signal.aborted) setHistoryState("failed"); });
    return () => controller.abort();
  }, [historyState]);
  const [syncFailed, setSyncFailed] = useState(false);
  useEffect(() => {
    const ids = requests.filter(p => p.status === "Pending").map(p => p.id);
    if (!ids.length) return;
    const controller = new AbortController();
    let running = false;
    async function refresh() {
      if (document.hidden || running) return;
      running = true;
      try {
        const paid = new Map<string, string>();
        for (let i = 0; i < ids.length; i += 100) {
          const { data, error } = await supabase.from("payment_requests")
            .select("id,paid_at").eq("environment", "production").eq("status", "Paid")
            .in("id", ids.slice(i, i + 100)).abortSignal(controller.signal);
          if (controller.signal.aborted) return;
          if (error) throw error;
          for (const row of data) paid.set(row.id, row.paid_at);
        }
        setSyncFailed(false);
        if (paid.size) setRequests(rows => rows.map(p => {
          const date = paid.get(p.id);
          return date ? { ...p, status: "Paid", paid_at: date } : p;
        }));
      } catch {
        if (!controller.signal.aborted) setSyncFailed(true);
      } finally {
        running = false;
      }
    }
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [requests]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const [dialog, setDialog] = useState<"new" | Payment | null>(null);
  const selected = dialog && dialog !== "new" ? requests.find(p => p.id === dialog.id) : null;
  const visible = requests.filter((p) =>
    (filter === "All" || p.status === filter) &&
    [p.client, p.invoice, p.description, p.email].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  );

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "").trim();
    const request = {
      id: requestId, client: field("client"), email: field("email"),
      invoice: field("invoice"), description: field("description"),
      cents: Math.round(Number(field("amount")) * 100),
    };
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await supabase.functions.invoke("square-production-link", { body: request });
      if (result.error || !result.data?.payment) {
        const details = await result.error?.context?.json?.().catch(() => null);
        setError(details?.error || "Could not create a live link. Check the function deployment and try again.");
        return;
      }
      const saved: Payment = result.data.payment;
      setRequests(previous => [saved, ...previous.filter(p => p.id !== saved.id)]);
      setQuery("");
      setFilter("All");
      setDialog(saved);
    } catch {
      setError("Could not reach Square checkout. Try again.");
      return;
    } finally {
      setBusy(false);
    }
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
          <p className="items-page-desc">Live Square payments · USD · {locationName || setupMessage}</p>
          {syncFailed && <p role="status">Couldn’t refresh payment statuses. Retrying automatically.</p>}
        </div>
      </div>
      {historyState === "loading" ? <p role="status">Loading payment requests…</p> :
        historyState === "failed" ? <p role="alert">Couldn’t load payment requests. <button className="btn-secondary" onClick={() => setHistoryState("loading")}>Retry</button></p> : <>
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
        <button disabled={!locationName} className="btn-primary items-add-btn" onClick={() => { setError(""); setRequestId(crypto.randomUUID()); setDialog("new"); }}>+ New request</button>
      </div>
      {!visible.length ? (
        <p className="items-empty" role="status">{requests.length ? "No matching requests." : "No live payment requests yet."}</p>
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
      </>}
      <Modal open={dialog !== null} onClose={() => { if (!busy) setDialog(null); }}
        title={selected ? "Payment details" : "New payment request"}>
        {dialog === "new" && (
          <form className="form-card pay-form" autoComplete="off" onSubmit={create} onChange={() => { setError(""); setRequestId(crypto.randomUUID()); }}>
            <p className="form-hint">Live checkout for {locationName}. Verify the amount and description before sharing the link. No email is sent.</p>
            <label>Amount (USD)<input disabled={busy} autoFocus name="amount" type="number" min="0.01" max="99999999.99" step="0.01" inputMode="decimal" placeholder="0.00" required /></label>
            <label>Client name<input disabled={busy} name="client" required pattern=".*\S.*" maxLength={100} /></label>
            <label>Email (optional)<input disabled={busy} type="email" name="email" maxLength={254} placeholder="client@example.com" /></label>
            <label>Description<input disabled={busy} name="description" required pattern=".*\S.*" maxLength={160} placeholder="Equipment rental" /></label>
            <label>Invoice number (optional)<input disabled={busy} name="invoice" maxLength={40} /></label>
            {error && <p role="alert">{error}</p>}
            <div className="form-buttons">
              <button disabled={busy} type="button" className="btn-secondary" onClick={() => setDialog(null)}>Cancel</button>
              <button disabled={busy} className="btn-primary">{busy ? "Creating…" : "Create live link"}</button>
            </div>
          </form>
        )}
        {selected && <PaymentDetails payment={selected} onClose={() => setDialog(null)} />}
      </Modal>
    </div>
  );
}
