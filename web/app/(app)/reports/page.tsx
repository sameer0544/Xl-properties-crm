import { requireAdmin } from "@/lib/auth";
import { dateRange, fmtDateTime } from "@/lib/dates";
import { loadReport } from "@/lib/reports";
import { STATUS_LABEL } from "@/lib/types";
import { DateRangeForm } from "@/components/DateRangeForm";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { supabase } = await requireAdmin();
  const range = dateRange(await searchParams);
  const { leads, attendance, agents, attendanceSummary } = await loadReport(supabase, range.fromIso, range.toExclusive);
  const exportHref = `/api/reports/export?from=${range.from}&to=${range.to}`;

  return (
    <>
      <h1>Reports</h1>
      <DateRangeForm from={range.from} to={range.to}>
        <a className="btn" href={exportHref}>Export to Excel</a>
      </DateRangeForm>

      <div className="panel">
        <h2>Agent performance ({leads.length} leads)</h2>
        <table>
          <thead><tr>
            <th>Agent</th><th className="num">Assigned</th><th className="num">Contacted</th><th className="num">Open</th>
            <th className="num">Won</th><th className="num">Lost</th><th className="num">Conversion</th><th className="num">Avg. hrs to first contact</th>
          </tr></thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.agent}>
                <td>{a.agent}</td><td className="num">{a.assigned}</td><td className="num">{a.contacted}</td>
                <td className="num">{a.open}</td><td className="num">{a.won}</td><td className="num">{a.lost}</td>
                <td className="num">{(a.conversion * 100).toFixed(1)}%</td>
                <td className="num">{a.avgHoursToContact == null ? "—" : a.avgHoursToContact.toFixed(1)}</td>
              </tr>
            ))}
            {!agents.length && <tr><td colSpan={8} className="muted">No leads in this period.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>Field staff attendance</h2>
        <table>
          <thead><tr><th>Name</th><th className="num">Days worked</th><th className="num">Sessions</th><th className="num">Hours</th></tr></thead>
          <tbody>
            {attendanceSummary.map((a) => (
              <tr key={a.name}><td>{a.name}</td><td className="num">{a.days}</td><td className="num">{a.sessions}</td><td className="num">{a.hours.toFixed(2)}</td></tr>
            ))}
            {!attendanceSummary.length && <tr><td colSpan={4} className="muted">No check-ins in this period.</td></tr>}
          </tbody>
        </table>
        {attendance.length > 0 && (
          <details style={{ marginTop: ".75rem" }}>
            <summary>All sessions ({attendance.length})</summary>
            <table>
              <thead><tr><th>Name</th><th>Check in</th><th>Check out</th><th>Reason</th><th className="num">Hours</th></tr></thead>
              <tbody>
                {attendance.map((s) => (
                  <tr key={s.session_id}>
                    <td>{s.full_name}</td><td>{fmtDateTime(s.check_in_at)}</td>
                    <td>{s.check_out_at ? fmtDateTime(s.check_out_at) : <span className="success">On duty</span>}</td>
                    <td>{s.check_out_reason?.replace(/_/g, " ") ?? "—"}</td><td className="num">{Number(s.hours).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>

      <div className="panel">
        <h2>Leads by status</h2>
        <div className="row">
          {Object.entries(STATUS_LABEL).map(([s, label]) => (
            <span key={s} className={`badge ${s}`}>{label}: {leads.filter((l) => l.status === s).length}</span>
          ))}
        </div>
      </div>
    </>
  );
}
