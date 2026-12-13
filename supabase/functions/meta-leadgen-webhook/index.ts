// Meta Lead Ads webhook → public.leads
//
// GET  : Meta's subscription handshake (hub.mode / hub.verify_token / hub.challenge)
// POST : leadgen notifications, signed with X-Hub-Signature-256.
//        Each notification is logged in meta_webhook_events, the full lead is
//        fetched from the Graph API and inserted into leads (idempotent on
//        meta_leadgen_id).
// POST ?action=retry : re-process failed events. Requires an admin's
//        Supabase JWT in the Authorization header (used by the dashboard).
//
// Secrets (supabase secrets set …):
//   META_APP_SECRET, META_VERIFY_TOKEN, META_PAGE_ACCESS_TOKEN
//   META_GRAPH_VERSION (optional, default below)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { fetchLead, type LeadgenChange, mapLeadToRow, verifySignature } from "../_shared/meta.ts";

const APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const VERIFY_TOKEN = Deno.env.get("META_VERIFY_TOKEN") ?? "";
const PAGE_TOKEN = Deno.env.get("META_PAGE_ACCESS_TOKEN") ?? "";
const GRAPH_VERSION = Deno.env.get("META_GRAPH_VERSION") ?? "v21.0";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function processEvent(db: SupabaseClient, change: LeadgenChange) {
  const { data: ev } = await db
    .from("meta_webhook_events")
    .select("id, attempts, status")
    .eq("leadgen_id", change.leadgen_id)
    .single();
  if (!ev || ev.status === "processed") return;

  try {
    const lead = await fetchLead(change.leadgen_id, PAGE_TOKEN, GRAPH_VERSION);
    const row = mapLeadToRow(lead, change);

    const { data: inserted, error } = await db
      .from("leads")
      .upsert(row, { onConflict: "meta_leadgen_id", ignoreDuplicates: true })
      .select("id")
      .maybeSingle();
    if (error) throw error;

    let leadId = inserted?.id;
    if (!leadId) {
      const { data: existing } = await db.from("leads").select("id")
        .eq("meta_leadgen_id", change.leadgen_id).single();
      leadId = existing?.id;
    }

    await db.from("meta_webhook_events").update({
      status: "processed", lead_id: leadId, attempts: ev.attempts + 1,
      processed_at: new Date().toISOString(), last_error: null,
    }).eq("id", ev.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("leadgen processing failed", change.leadgen_id, msg);
    await db.from("meta_webhook_events").update({
      status: "failed", attempts: ev.attempts + 1, last_error: msg.slice(0, 1000),
    }).eq("id", ev.id);
  }
}

async function handleNotification(req: Request) {
  const raw = await req.text();
  if (!APP_SECRET || !(await verifySignature(raw, req.headers.get("x-hub-signature-256"), APP_SECRET))) {
    return new Response("invalid signature", { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (payload?.object !== "page") return new Response("ignored", { status: 200 });

  const changes: LeadgenChange[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field === "leadgen" && change.value?.leadgen_id) {
        changes.push({ ...change.value, leadgen_id: String(change.value.leadgen_id) });
      }
    }
  }

  // Log first so nothing is lost even if the Graph API call fails.
  if (changes.length) {
    const { error } = await supabase.from("meta_webhook_events").upsert(
      changes.map((c) => ({
        leadgen_id: c.leadgen_id, page_id: c.page_id ?? null, form_id: c.form_id ?? null, payload: c,
      })),
      { onConflict: "leadgen_id", ignoreDuplicates: true },
    );
    if (error) {
      console.error("could not log webhook events", error);
      return new Response("storage error", { status: 500 }); // Meta will retry
    }
  }

  for (const c of changes) await processEvent(supabase, c);
  // Failures are stored as 'failed' and can be retried from the dashboard,
  // so acknowledge to Meta either way.
  return new Response("EVENT_RECEIVED", { status: 200 });
}

async function handleRetry(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "unauthorized" }, 401);

  // Use the caller's JWT so is_admin() evaluates against them.
  const asCaller = createClient(Deno.env.get("SUPABASE_URL")!, (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: isAdmin, error } = await asCaller.rpc("is_admin");
  if (error || !isAdmin) return json({ error: "forbidden" }, 403);

  const { data: failed } = await supabase.from("meta_webhook_events")
    .select("payload").eq("status", "failed").lt("attempts", 10).limit(50);
  for (const ev of failed ?? []) await processEvent(supabase, ev.payload as LeadgenChange);
  return json({ retried: failed?.length ?? 0 });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && VERIFY_TOKEN && token === VERIFY_TOKEN && challenge) {
      return new Response(challenge, { status: 200 });
    }
    return new Response("forbidden", { status: 403 });
  }

  if (req.method === "POST") {
    if (url.searchParams.get("action") === "retry") return handleRetry(req);
    return handleNotification(req);
  }

  return new Response("method not allowed", { status: 405 });
});
