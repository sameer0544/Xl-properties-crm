import type { SupabaseClient } from "@supabase/supabase-js";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/types";

export type LeadRow = {
  id: string; lead_created_at: string; full_name: string | null; phone: string | null; email: string | null;
  source: string; meta_campaign_name: string | null; meta_ad_name: string | null; status: LeadStatus;
  assigned_to: string | null; assigned_to_name: string | null; assigned_at: string | null;
  next_follow_up_at: string | null; notes: string | null; custom_fields: Record<string, string>;
};

export type AttendanceRow = {
  session_id: string; user_id: string; full_name: string; work_date: string; check_in_at: string;
  check_out_at: string | null; check_out_reason: string | null; hours: number; ping_count: number;
};

export type AgentPerf = {
  agent: string; assigned: number; contacted: number; won: number; lost: number; open: number;
  conversion: number; avgHoursToContact: number | null;
  byStatus: Record<LeadStatus, number>;
};

/** Load all report data for a date range. Pages through results to avoid the 1000-row cap. */
export async function loadReport(supabase: SupabaseClient, fromIso: string, toExclusive: string) {
  const leads = await fetchAll<LeadRow>((from, to) =>
    supabase.from("v_lead_report").select("*")
      .gte("lead_created_at", fromIso).lt("lead_created_at", toExclusive)
      .order("lead_created_at", { ascending: true }).range(from, to));

  const attendance = await fetchAll<AttendanceRow>((from, to) =>
    supabase.from("v_attendance_report").select("*")
      .gte("check_in_at", fromIso).lt("check_in_at", toExclusive)
      .order("check_in_at", { ascending: true }).range(from, to));

  // First "contacted-or-later" status change per lead, for time-to-first-contact.
  const ids = leads.map((l) => l.id);
  const firstContact = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("lead_activities").select("lead_id, created_at, detail")
      .eq("type", "status_change").in("lead_id", ids.slice(i, i + 200)).order("created_at");
    for (const a of data ?? []) {
      const from = (a.detail as { from?: string }).from;
      if (from === "new" && !firstContact.has(a.lead_id)) firstContact.set(a.lead_id, a.created_at);
    }
  }

  type Acc = AgentPerf & { _contactHours: number[] };
  const perf = new Map<string, Acc>();
  for (const l of leads) {
    const key = l.assigned_to_name ?? (l.assigned_to ? "Inactive user" : "Unassigned");
    let p = perf.get(key);
    if (!p) {
      p = {
        agent: key, assigned: 0, contacted: 0, won: 0, lost: 0, open: 0, conversion: 0, avgHoursToContact: null,
        byStatus: Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>,
        _contactHours: [],
      };
      perf.set(key, p);
    }
    p.assigned++;
    p.byStatus[l.status]++;
    if (l.status !== "new") p.contacted++;
    if (l.status === "won") p.won++;
    else if (l.status === "lost") p.lost++;
    else p.open++;
    const fc = firstContact.get(l.id);
    const start = l.assigned_at ?? l.lead_created_at;
    if (fc) p._contactHours.push(Math.max(0, (Date.parse(fc) - Date.parse(start)) / 3600_000));
  }
  const agents: AgentPerf[] = [...perf.values()].map(({ _contactHours, ...p }) => ({
    ...p,
    conversion: p.assigned ? p.won / p.assigned : 0,
    avgHoursToContact: _contactHours.length ? _contactHours.reduce((a, b) => a + b, 0) / _contactHours.length : null,
  })).sort((a, b) => b.assigned - a.assigned);

  // Attendance summary: per person, total days and hours.
  const att = new Map<string, { name: string; days: Set<string>; hours: number; sessions: number }>();
  for (const r of attendance) {
    const a = att.get(r.user_id) ?? { name: r.full_name, days: new Set<string>(), hours: 0, sessions: 0 };
    a.days.add(r.work_date);
    a.hours += Number(r.hours);
    a.sessions++;
    att.set(r.user_id, a);
  }
  const attendanceSummary = [...att.values()].map((a) => ({
    name: a.name, days: a.days.size, sessions: a.sessions, hours: Math.round(a.hours * 100) / 100,
  })).sort((a, b) => b.hours - a.hours);

  return { leads, attendance, agents, attendanceSummary };
}

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < size) break;
  }
  return out;
}
