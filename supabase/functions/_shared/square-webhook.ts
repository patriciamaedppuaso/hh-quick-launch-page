import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();

// Square signs the exact registered URL followed by the unmodified request body.
async function verified(signature: string, secret: string, url: string, body: string) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(url + body));
}

export function servePaymentWebhook(environment: "sandbox" | "production") {
  const live = environment === "production";
  Deno.serve(async req => {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const signature = req.headers.get("x-square-hmacsha256-signature");
    if (!signature) return new Response(null, { status: 403 });
    const base = Deno.env.get("SUPABASE_URL")!;
    const secret = Deno.env.get(live ? "SQUARE_PRODUCTION_WEBHOOK_SIGNATURE_KEY" : "SQUARE_SANDBOX_WEBHOOK_SIGNATURE_KEY");
    const location = Deno.env.get(live ? "SQUARE_PRODUCTION_LOCATION_ID" : "SQUARE_LOCATION_ID");
    if (!secret || !location) return new Response("Missing webhook configuration", { status: 503 });
    const body = await req.text();
    if (!await verified(signature, secret, base + "/functions/v1/square-" + environment + "-webhook", body)) {
      return new Response(null, { status: 403 });
    }
    let event;
    try {
      event = JSON.parse(body);
    } catch {
      return new Response(null, { status: 400 });
    }
    const payment = event?.data?.object?.payment;
    if (!["payment.created", "payment.updated"].includes(event?.type) ||
        payment?.status !== "COMPLETED" || payment.location_id !== location ||
        typeof payment.order_id !== "string" || !payment.order_id ||
        payment.amount_money?.currency !== "USD" || !Number.isSafeInteger(payment.amount_money.amount) ||
        !Number.isFinite(Date.parse(payment.updated_at))) {
      return new Response("Ignored");
    }

    // A conditional update also handles duplicate and out-of-order deliveries.
    const db = createClient(base, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error, data } = await db.from("payment_requests")
      .update({ status: "Paid", paid_at: payment.updated_at })
      .eq("environment", environment).eq("status", "Pending")
      .eq("square_order_id", payment.order_id)
      .eq("currency", "USD").eq("cents", payment.amount_money.amount)
      .select("id");
    if (error) {
      console.error("Payment update failed", error.code);
      return new Response("Retry later", { status: 503 });
    }
    return new Response(data.length ? "Updated" : "No matching pending request");
  });
}
