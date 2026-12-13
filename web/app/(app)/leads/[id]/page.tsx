import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { LEAD_STATUSES, STATUS_LABEL, type Lead, type LeadActivity, type Profile } from "@/lib/types";
import { fmtDateTime } from "@/lib/dates";
import { ResultForm } from "@/components/ResultForm";
import { addLeadNote, updateLead } from "@/app/actions";

export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile } = await requireProfile();

  const { data: lead } = await supabase.from("leads").select("*").eq("id", id).maybeSingle<Lead>();
  if (!lead) notFound(); // also what an agent sees for someone else's lead (RLS)

  const [{ data: activities }, { data: people }] = await Promise.all([
    supabase.from("lead_activities").select("*").eq("lead_id", id).order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name"), // agents only get their own row back
  ]);
  const names = new Map(((people ?? []) as Pick<Profile, "id" | "full_name">[]).map((p) => [p.id, p.full_name]));
  const who = (uid: string | null) => (uid ? names.get(uid) ?? "Admin" : "System");

  const followUpLocal = lead.next_follow_up_at
    ? new Date(new Date(lead.next_follow_up_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : "";

  return (
    <>
      <p><Link href="/leads">← Leads</Link></p>
      <h1>{lead.full_name || "(no name)"} <span className={`badge ${lead.status}`}>{STATUS_LABEL[lead.status]}</span></h1>

      <div className="grid two-col">
        <div className="panel">
          <h2>Contact</h2>
          <table><tbody>
            <tr><th>Phone</th><td>{lead.phone ? <><a href={`tel:${lead.phone}`}>{lead.phone}</a> · <a href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`} target="_blank">WhatsApp</a></> : "—"}</td></tr>
            <tr><th>Email</th><td>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</td></tr>
            <tr><th>Received</th><td>{fmtDateTime(lead.lead_created_at)}</td></tr>
            <tr><th>Source</th><td>{lead.source}{lead.meta_platform ? ` (${lead.meta_platform})` : ""}</td></tr>
            {lead.meta_campaign_name && <tr><th>Campaign</th><td>{lead.meta_campaign_name}</td></tr>}
            {lead.meta_adset_name && <tr><th>Ad set</th><td>{lead.meta_adset_name}</td></tr>}
            {lead.meta_ad_name && <tr><th>Ad</th><td>{lead.meta_ad_name}</td></tr>}
            {profile.role === "admin" && <tr><th>Assigned to</th><td>{lead.assigned_to ? who(lead.assigned_to) : "Unassigned"} {lead.assigned_at && <span className="muted">since {fmtDateTime(lead.assigned_at)}</span>}</td></tr>}
          </tbody></table>
          {Object.keys(lead.custom_fields ?? {}).length > 0 && (
            <>
              <h2 style={{ marginTop: "1rem" }}>Form answers</h2>
              <table><tbody>
                {Object.entries(lead.custom_fields).map(([k, v]) => (
                  <tr key={k}><th>{k.replace(/_/g, " ")}</th><td>{String(v)}</td></tr>
                ))}
              </tbody></table>
            </>
          )}
        </div>

        <div>
          <div className="panel">
            <h2>Update</h2>
            <ResultForm action={updateLead.bind(null, lead.id)} className="grid">
              <label>Status{" "}
                <select name="status" defaultValue={lead.status}>
                  {LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </label>
              <label>Next follow-up{" "}
                <input type="datetime-local" name="next_follow_up_at" defaultValue={followUpLocal} />
              </label>
              <textarea name="notes" rows={3} placeholder="Summary notes" defaultValue={lead.notes ?? ""} />
              <div><button>Save</button></div>
            </ResultForm>
          </div>

          <div className="panel">
            <h2>Activity</h2>
            <ResultForm action={addLeadNote.bind(null, lead.id)} resetOnSuccess className="grid">
              <textarea name="text" rows={2} placeholder="Log a call or add a note" required />
              <div className="row">
                <select name="type" defaultValue="note">
                  <option value="note">Note</option>
                  <option value="call">Call</option>
                </select>
                <button>Add</button>
              </div>
            </ResultForm>
            <table style={{ marginTop: ".75rem" }}><tbody>
              {((activities ?? []) as LeadActivity[]).map((a) => (
                <tr key={a.id}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{fmtDateTime(a.created_at)}</td>
                  <td>{describe(a, who)}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        </div>
      </div>
    </>
  );
}

function describe(a: LeadActivity, who: (id: string | null) => string) {
  const d = a.detail as Record<string, string | null>;
  switch (a.type) {
    case "created": return <>Lead created ({d.source})</>;
    case "assigned": return <>{who(a.actor_id)} assigned to <b>{d.to ? who(d.to) : "nobody"}</b></>;
    case "status_change": return <>{who(a.actor_id)} changed status {STATUS_LABEL[d.from as keyof typeof STATUS_LABEL] ?? d.from} → <b>{STATUS_LABEL[d.to as keyof typeof STATUS_LABEL] ?? d.to}</b></>;
    case "call": return <><b>Call</b> by {who(a.actor_id)}: {d.text}</>;
    default: return <><b>{who(a.actor_id)}</b>: {d.text}</>;
  }
}
