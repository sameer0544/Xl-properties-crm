import Link from "next/link";
import { requireProfile } from "@/lib/auth";
import { LEAD_STATUSES, STATUS_LABEL, type Lead, type Profile } from "@/lib/types";
import { LeadsTable } from "@/components/LeadsTable";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { ResultForm } from "@/components/ResultForm";
import { createManualLead } from "@/app/actions";

const PAGE_SIZE = 100;

type SP = { status?: string; agent?: string; assigned?: string; q?: string; page?: string };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, profile } = await requireProfile();
  const sp = await searchParams;
  const isAdmin = profile.role === "admin";
  const page = Math.max(1, Number(sp.page) || 1);

  // RLS already limits agents to their own leads; filters below are UI only.
  let query = supabase.from("leads").select("*", { count: "exact" })
    .order("lead_created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (sp.status && (LEAD_STATUSES as readonly string[]).includes(sp.status)) query = query.eq("status", sp.status);
  if (isAdmin && sp.assigned === "none") query = query.is("assigned_to", null);
  if (isAdmin && sp.agent) query = query.eq("assigned_to", sp.agent);
  if (sp.q) {
    const q = sp.q.replace(/[%,()]/g, " ").trim();
    if (q) query = query.or(`full_name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`);
  }

  const [{ data: leads, count, error }, { data: agents }] = await Promise.all([
    query,
    isAdmin
      ? supabase.from("profiles").select("*").eq("active", true).order("full_name")
      : Promise.resolve({ data: [] as Profile[] }),
  ]);

  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) => new URLSearchParams({ ...sp, page: String(p) } as Record<string, string>).toString();

  return (
    <>
      <RealtimeRefresh table="leads" />
      <h1>{isAdmin ? "Leads" : "My leads"} <span className="muted" style={{ fontSize: ".9rem" }}>({total})</span></h1>

      <form className="row" method="get" style={{ marginBottom: "1rem" }}>
        <input name="q" placeholder="Search name, phone, email" defaultValue={sp.q} />
        <select name="status" defaultValue={sp.status ?? ""}>
          <option value="">All statuses</option>
          {LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        {isAdmin && (
          <>
            <select name="agent" defaultValue={sp.agent ?? ""}>
              <option value="">All agents</option>
              {(agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
            <label className="row"><input type="checkbox" name="assigned" value="none" defaultChecked={sp.assigned === "none"} /> Unassigned only</label>
          </>
        )}
        <button className="secondary">Filter</button>
        <Link href="/leads" className="muted">Clear</Link>
      </form>

      {error && <div className="panel error">{error.message}</div>}
      <LeadsTable leads={(leads ?? []) as Lead[]} agents={(agents ?? []) as Profile[]} isAdmin={isAdmin} />

      {pages > 1 && (
        <div className="row">
          {page > 1 && <Link href={`/leads?${qs(page - 1)}`}>← Previous</Link>}
          <span className="muted">Page {page} of {pages}</span>
          {page < pages && <Link href={`/leads?${qs(page + 1)}`}>Next →</Link>}
        </div>
      )}

      {isAdmin && (
        <details className="panel" style={{ marginTop: "1rem" }}>
          <summary>Add a lead manually</summary>
          <ResultForm action={createManualLead} resetOnSuccess className="grid" >
            <div className="row" style={{ marginTop: ".75rem" }}>
              <input name="full_name" placeholder="Full name" />
              <input name="phone" placeholder="Phone" />
              <input name="email" type="email" placeholder="Email" />
              <select name="assigned_to" defaultValue="">
                <option value="">Unassigned</option>
                {(agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </select>
            </div>
            <textarea name="notes" placeholder="Notes" rows={2} />
            <div><button>Add lead</button></div>
          </ResultForm>
        </details>
      )}
    </>
  );
}
