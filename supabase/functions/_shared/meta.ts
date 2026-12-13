// Helpers for Meta (Facebook) Lead Ads.

export type LeadgenChange = {
  leadgen_id: string;
  page_id?: string;
  form_id?: string;
  ad_id?: string;
  adgroup_id?: string;
  created_time?: number;
};

type FieldData = { name: string; values: string[] };

export type GraphLead = {
  id: string;
  created_time: string;
  field_data: FieldData[];
  ad_id?: string;
  ad_name?: string;
  adset_name?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string;
};

const enc = new TextEncoder();

/** Verify Meta's X-Hub-Signature-256 header ("sha256=<hex>") over the raw body. */
export async function verifySignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = header.slice("sha256=".length).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export async function fetchLead(leadgenId: string, accessToken: string, graphVersion: string) {
  const fields = "id,created_time,field_data,ad_id,ad_name,adset_name,campaign_name,form_id,platform";
  const url = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(leadgenId)}` +
    `?fields=${fields}&access_token=${encodeURIComponent(accessToken)}`;
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`Graph API ${res.status}: ${body?.error?.message ?? JSON.stringify(body)}`);
  }
  return body as GraphLead;
}

/** Map a Lead Ads form submission onto a row of public.leads. */
export function mapLeadToRow(lead: GraphLead, change: LeadgenChange) {
  const answers: Record<string, string> = {};
  for (const f of lead.field_data ?? []) answers[f.name] = (f.values ?? []).join(", ");

  const take = (...keys: string[]) => {
    for (const k of keys) {
      if (answers[k]) {
        const v = answers[k];
        delete answers[k];
        return v;
      }
    }
    return null;
  };

  const first = take("first_name");
  const last = take("last_name");
  const fullName = take("full_name", "name") ?? ([first, last].filter(Boolean).join(" ") || null);
  const email = take("email", "work_email");
  const phone = take("phone_number", "phone", "mobile_number", "work_phone_number");

  return {
    source: "facebook",
    meta_leadgen_id: lead.id,
    meta_page_id: change.page_id ?? null,
    meta_form_id: lead.form_id ?? change.form_id ?? null,
    meta_ad_id: lead.ad_id ?? change.ad_id ?? null,
    meta_ad_name: lead.ad_name ?? null,
    meta_adset_name: lead.adset_name ?? null,
    meta_campaign_name: lead.campaign_name ?? null,
    meta_platform: lead.platform ?? null,
    full_name: fullName,
    email,
    phone,
    custom_fields: answers,
    lead_created_at: lead.created_time ? new Date(lead.created_time).toISOString() : new Date().toISOString(),
  };
}
