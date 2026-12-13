import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dateRange } from "@/lib/dates";
import { LEAD_STATUSES, STATUS_LABEL, type LeadStatus, type Profile } from "@/lib/types";
import { DateRangeForm } from "@/components/DateRangeForm";
import { ActionButton } from "@/components/ActionButton";
import { retryFailedMetaEvents } from "@/app/actions";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { supabase } = await requireAdmin();
  const range = dateRange(await searchParams);

  const [{ data: leads }, { data: team }, { count: checkedIn }] = await Promise.all([
    supabase.from("leads").select("status, assigned_to, source, meta_campaign_name")
      .gte("lead_created_at", range.fromIso).lt("lead_created_at", range.toExclusive),
    supabase.from("profiles").select("*").eq("active", true).order("full_name"),
    supabase.from("attendance_sessions").select("id", { count: "exact", head: true }).is("check_out_at", null),
  ]);

  // Webhook health (meta_webhook_events is service-role only; caller verified as admin above).
  const { count: failedEvents } = await createAdminClient()
    .from("meta_webhook_events").select("id", { count: "exact", head: true }).eq("status", "failed");

  const all = leads ?? [];
  const byStatus = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
  const byAgent = new Map<string, { total: number; won: number; open: number }>();
  const byCampaign = new Map<string, number>();
  let unassigned = 0;
  for (const l of all) {
    byStatus[l.status as LeadStatus]++;
    if (!l.assigned_to) unassigned++;
    else {
      const a = byAgent.get(l.assigned_to) ?? { total: 0, won: 0, open: 0 };
      a.total++;
      if (l.status === "won") a.won++;
      if (l.status !== "won" && l.status !== "lost") a.open++;
      byAgent.set(l.assigned_to, a);
    }
    const c = l.meta_campaign_name ?? (l.source === "facebook" ? "(no campaign)" : l.source);
    byCampaign.set(c, (byCampaign.get(c) ?? 0) + 1);
  }
  const won = byStatus.won;
  const conversion = all.length ? ((won / all.length) * 100).toFixed(1) + "%" : "—";
  const maxStatus = Math.max(1, ...Object.values(byStatus));
  const names = new Map((team as Profile[] | null ?? []).map((p) => [p.id, p.full_name]));

  return (
    <>
      <h1>Dashboard</h1>
      <DateRangeForm from={range.from} to={range.to} />

      <div className="grid kpis" style={{ marginBottom: "1rem" }}>
        <Kpi label="Leads in period" value={all.length} />
        <Kpi label="Unassigned" value={unassigned} href="/leads?assigned=none" />
        <Kpi label="Won" value={won} />
        <Kpi label="Conversion" value={conversion} />
        <Kpi label="Field staff checked in" value={checkedIn ?? 0} href="/live-map" />
      </div>

      {!!failedEvents && (
        <div className="panel row">
          <span className="error">{failedEvents} Facebook lead(s) failed to import.</span>
          <ActionButton action={retryFailedMetaEvents} label="Retry now" className="secondary" />
        </div>
      )}

      <div className="grid two-col">
        <div className="panel">
          <h2>Pipeline</h2>
          <table><tbody>
            {LEAD_STATUSES.map((s) => (
              <tr key={s}>
                <td style={{ width: 110 }}><span className={`badge ${s}`}>{STATUS_LABEL[s]}</span></td>
                <td><div className="bar" style={{ width: `${(byStatus[s] / maxStatus) * 100}%` }} /></td>
                <td className="num" style={{ width: 50 }}>{byStatus[s]}</td>
              </tr>
            ))}
          </tbody></table>
        </div>

        <div className="panel">
          <h2>By agent</h2>
          <table>
            <thead><tr><th>Agent</th><th className="num">Assigned</th><th className="num">Open</th><th className="num">Won</th></tr></thead>
            <tbody>
              {[...byAgent.entries()].sort((a, b) => b[1].total - a[1].total).map(([id, a]) => (
                <tr key={id}>
                  <td><Link href={`/leads?agent=${id}`}>{names.get(id) ?? "Inactive user"}</Link></td>
                  <td className="num">{a.total}</td><td className="num">{a.open}</td><td className="num">{a.won}</td>
                </tr>
              ))}
              {!byAgent.size && <tr><td colSpan={4} className="muted">No assigned leads in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="panel">
          <h2>By campaign / source</h2>
          <table><tbody>
            {[...byCampaign.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
              <tr key={c}><td>{c}</td><td className="num">{n}</td></tr>
            ))}
            {!byCampaign.size && <tr><td className="muted">No leads in this period.</td></tr>}
          </tbody></table>
        </div>
      </div>
    </>
  );
}

function Kpi({ label, value, href }: { label: string; value: React.ReactNode; href?: string }) {
  const body = (<><div className="label">{label}</div><div className="value">{value}</div></>);
  return <div className="panel kpi" style={{ margin: 0 }}>{href ? <Link href={href}>{body}</Link> : body}</div>;
}
