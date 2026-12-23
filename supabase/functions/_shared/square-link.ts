import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
function reply(body: object, status = 200) {
  return Response.json(body, { headers, status });
}

export function servePaymentLink(environment: "sandbox" | "production") {
  const live = environment === "production";
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers });
    if (req.method !== "POST") return reply({ error: "POST required" }, 405);

    // Verify the session here, as in manage-user.
    const jwt = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jwt) return reply({ error: "Sign in required" }, 401);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user }, error } = await db.auth.getUser(jwt);
    if (error || !user) return reply({ error: "Sign in required" }, 401);
    const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).single();
    if (profile?.role !== "admin") return reply({ error: "Admin access required" }, 403);

    const { action, id, cents, description, client, email = "", invoice = "" } = await req.json().catch(() => null) ?? {};
    if (live) {
      const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: "Bearer " + jwt } },
      });
      const access = await caller.rpc("can_manage_live_payments");
      if (access.data !== true) return reply({ error: "Live payment access required" }, 403);
      if (!Deno.env.get("SQUARE_PRODUCTION_WEBHOOK_SIGNATURE_KEY")) {
        return reply({ error: "Configure the production webhook before creating live links." }, 503);
      }
    }
    const token = Deno.env.get(live ? "SQUARE_PRODUCTION_ACCESS_TOKEN" : "SQUARE_ACCESS_TOKEN");
    const location = Deno.env.get(live ? "SQUARE_PRODUCTION_LOCATION_ID" : "SQUARE_LOCATION_ID");
    if (!token || !location) return reply({ error: "Square configuration missing" }, 503);

    const api = live ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
    if (live) {
      try {
        const check = await fetch(api + "/v2/locations/" + encodeURIComponent(location), {
          headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(8000),
        });
        const seller = (await check.json()).location;
        if (!check.ok || seller?.id !== location || seller.status !== "ACTIVE" ||
            seller.currency !== "USD" || !seller.capabilities?.includes("CREDIT_CARD_PROCESSING")) {
          return reply({ error: "Verify the live Square location supports USD card payments." }, 503);
        }
        if (action === "check") return reply({ location: seller.name || seller.id });
      } catch {
        return reply({ error: "Could not verify the live Square location." }, 503);
      }
    }

    if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ||
        !Number.isSafeInteger(cents) || cents < 1 || cents > 9999999999 ||
        typeof client !== "string" || !client.trim() || client.length > 100 ||
        typeof email !== "string" || email.length > 254 ||
        typeof invoice !== "string" || invoice.length > 40 ||
        typeof description !== "string" || !description.trim() || description.length > 160) {
      return reply({ error: "Invalid payment request" }, 400);
    }
    const fields = { environment, client: client.trim(), email: email.trim(), invoice: invoice.trim(),
      description: description.trim(), cents, created_by: user.id };
    const lookup = () => db.from("payment_requests").select("*").eq("id", id).maybeSingle();
    const existing = await lookup();
    if (existing.error) return reply({ error: "Payment storage unavailable. Please retry." }, 503);
    function saved(row: Record<string, unknown>) {
      if (Object.entries(fields).some(([key, value]) => row[key] !== value)) {
        return reply({ error: "This request ID is already in use." }, 409);
      }
      return reply({ payment: row, url: row.url });
    }
    if (existing.data) return saved(existing.data);

    try {
      const response = await fetch(api + "/v2/online-checkout/payment-links", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          idempotency_key: id,
          quick_pay: { name: description.trim(), price_money: { amount: cents, currency: "USD" }, location_id: location },
        }),
      });
      const result = await response.json();
      const link = result.payment_link;
      if (!response.ok || !link?.url || !link.id || !link.order_id) {
        console.warn("Square rejected link", response.status, result.errors?.[0]?.code);
        return reply({ error: "Square rejected the request. Check the Square location, token and USD amount." }, 502);
      }
      const inserted = await db.from("payment_requests").insert({
        id, ...fields, square_link_id: link.id, square_order_id: link.order_id, url: link.url,
      }).select().single();
      if (inserted.data) return saved(inserted.data);
      // A concurrent retry may have already saved this same Square link.
      const retry = await lookup();
      if (retry.data) return saved(retry.data);
      return reply({ error: "Square created a link but saving failed. Retry without changing the form." }, 503);
    } catch {
      return reply({ error: "Square unavailable. Retry this request." }, 502);
    }
  });
}
