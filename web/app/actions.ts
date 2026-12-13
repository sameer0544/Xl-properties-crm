"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/types";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Admin: assign (or unassign with agentId = null) one or more leads. */
export async function assignLeads(leadIds: string[], agentId: string | null): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  if (!leadIds.length) return { ok: false, error: "No leads selected" };
  const { error } = await supabase.from("leads").update({ assigned_to: agentId }).in("id", leadIds);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Agent (own leads) or admin: update status / notes / follow-up. RLS + trigger enforce scope. */
export async function updateLead(leadId: string, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireProfile();
  const status = String(formData.get("status") ?? "") as LeadStatus;
  if (!LEAD_STATUSES.includes(status)) return { ok: false, error: "Invalid status" };
  const followUp = String(formData.get("next_follow_up_at") ?? "");
  const { error } = await supabase.from("leads").update({
    status,
    notes: String(formData.get("notes") ?? "") || null,
    next_follow_up_at: followUp ? new Date(followUp).toISOString() : null,
  }).eq("id", leadId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/leads/${leadId}`);
  return { ok: true, message: "Saved" };
}

export async function addLeadNote(leadId: string, formData: FormData): Promise<ActionResult> {
  const { supabase, user } = await requireProfile();
  const text = String(formData.get("text") ?? "").trim();
  const type = formData.get("type") === "call" ? "call" : "note";
  if (!text) return { ok: false, error: "Note is empty" };
  const { error } = await supabase.from("lead_activities").insert({
    lead_id: leadId, actor_id: user.id, type, detail: { text },
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/** Admin: add a lead by hand (walk-in, phone call, referral). */
export async function createManualLead(formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const full_name = String(formData.get("full_name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (!full_name && !phone) return { ok: false, error: "Name or phone is required" };
  const { error } = await supabase.from("leads").insert({
    source: "manual",
    full_name: full_name || null,
    phone: phone || null,
    email: String(formData.get("email") ?? "").trim() || null,
    notes: String(formData.get("notes") ?? "").trim() || null,
    assigned_to: String(formData.get("assigned_to") ?? "") || null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  return { ok: true, message: "Lead added" };
}

/** Admin: create a staff account with a temporary password to hand over. */
export async function createTeamMember(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const full_name = String(formData.get("full_name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const is_field_staff = formData.get("is_field_staff") === "on";
  if (!email || !full_name) return { ok: false, error: "Name and email are required" };

  const tempPassword = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.createUser({
    email,
    password: tempPassword,
    email_confirm: true,
    user_metadata: { full_name, phone, is_field_staff },
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/team");
  return { ok: true, message: `Account created. Temporary password: ${tempPassword}` };
}

export async function updateTeamMember(
  userId: string,
  patch: { role?: "admin" | "agent"; is_field_staff?: boolean; active?: boolean },
): Promise<ActionResult> {
  const { supabase, user } = await requireAdmin();
  if (userId === user.id && (patch.role === "agent" || patch.active === false)) {
    return { ok: false, error: "You cannot demote or deactivate yourself" };
  }
  const { error } = await supabase.from("profiles").update(patch).eq("id", userId);
  if (error) return { ok: false, error: error.message };
  if (patch.active !== undefined) {
    // Block / unblock sign-in as well, so a deactivated user's token stops refreshing.
    await createAdminClient().auth.admin.updateUserById(userId, {
      ban_duration: patch.active ? "none" : "876000h",
    });
  }
  if (patch.active === false || patch.is_field_staff === false) {
    await supabase.rpc("admin_check_out", { p_user: userId });
  }
  revalidatePath("/team");
  return { ok: true };
}

export async function forceCheckOut(userId: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_check_out", { p_user: userId });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/live-map");
  return { ok: true };
}

/** Admin: re-run failed Meta webhook events via the edge function. */
export async function retryFailedMetaEvents(): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false, error: "No session" };
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/meta-leadgen-webhook?action=retry`,
    { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` } },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: body.error ?? `HTTP ${res.status}` };
  revalidatePath("/dashboard");
  return { ok: true, message: `Retried ${body.retried} event(s)` };
}
