import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { dateRange } from "@/lib/dates";
import { loadReport } from "@/lib/reports";
import { STATUS_LABEL } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const range = dateRange({
    from: req.nextUrl.searchParams.get("from") ?? undefined,
    to: req.nextUrl.searchParams.get("to") ?? undefined,
  });
  const { leads, attendance, agents, attendanceSummary } = await loadReport(supabase, range.fromIso, range.toExclusive);

  const wb = new ExcelJS.Workbook();
  wb.creator = "XL Properties CRM";
  wb.created = new Date();

  const style = (ws: ExcelJS.Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  };

  // Summary
  const summary = wb.addWorksheet("Agent performance");
  summary.columns = [
    { header: "Agent", key: "agent", width: 24 },
    { header: "Assigned", key: "assigned", width: 10 },
    { header: "Contacted", key: "contacted", width: 10 },
    ...Object.entries(STATUS_LABEL).map(([k, label]) => ({ header: label, key: `s_${k}`, width: 11 })),
    { header: "Open", key: "open", width: 8 },
    { header: "Conversion", key: "conversion", width: 11, style: { numFmt: "0.0%" } },
    { header: "Avg hrs to first contact", key: "avgHoursToContact", width: 14, style: { numFmt: "0.0" } },
  ];
  agents.forEach(({ byStatus, ...a }) =>
    summary.addRow({ ...a, ...Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [`s_${k}`, v])) }));
  style(summary);

  // Leads
  const customKeys = [...new Set(leads.flatMap((l) => Object.keys(l.custom_fields ?? {})))].sort();
  const ls = wb.addWorksheet("Leads");
  ls.columns = [
    { header: "Received", key: "received", width: 18, style: { numFmt: "yyyy-mm-dd hh:mm" } },
    { header: "Name", key: "full_name", width: 22 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Email", key: "email", width: 26 },
    { header: "Source", key: "source", width: 10 },
    { header: "Campaign", key: "meta_campaign_name", width: 22 },
    { header: "Ad", key: "meta_ad_name", width: 22 },
    { header: "Status", key: "status", width: 12 },
    { header: "Assigned to", key: "assigned_to_name", width: 18 },
    { header: "Assigned at", key: "assigned", width: 18, style: { numFmt: "yyyy-mm-dd hh:mm" } },
    { header: "Next follow-up", key: "follow", width: 18, style: { numFmt: "yyyy-mm-dd hh:mm" } },
    { header: "Notes", key: "notes", width: 30 },
    ...customKeys.map((k) => ({ header: k.replace(/_/g, " "), key: `cf_${k}`, width: 18 })),
  ];
  for (const l of leads) {
    ls.addRow({
      ...l,
      received: new Date(l.lead_created_at),
      status: STATUS_LABEL[l.status],
      assigned: l.assigned_at ? new Date(l.assigned_at) : null,
      follow: l.next_follow_up_at ? new Date(l.next_follow_up_at) : null,
      ...Object.fromEntries(customKeys.map((k) => [`cf_${k}`, l.custom_fields?.[k] ?? ""])),
    });
  }
  style(ls);

  // Attendance
  const as = wb.addWorksheet("Attendance summary");
  as.columns = [
    { header: "Name", key: "name", width: 24 },
    { header: "Days worked", key: "days", width: 12 },
    { header: "Sessions", key: "sessions", width: 10 },
    { header: "Hours", key: "hours", width: 10, style: { numFmt: "0.00" } },
  ];
  attendanceSummary.forEach((a) => as.addRow(a));
  style(as);

  const at = wb.addWorksheet("Attendance sessions");
  at.columns = [
    { header: "Name", key: "full_name", width: 24 },
    { header: "Work date", key: "work_date", width: 12 },
    { header: "Check in", key: "in", width: 18, style: { numFmt: "yyyy-mm-dd hh:mm" } },
    { header: "Check out", key: "out", width: 18, style: { numFmt: "yyyy-mm-dd hh:mm" } },
    { header: "Check-out reason", key: "check_out_reason", width: 18 },
    { header: "Hours", key: "hours", width: 10, style: { numFmt: "0.00" } },
    { header: "Location pings", key: "ping_count", width: 14 },
  ];
  for (const s of attendance) {
    at.addRow({
      ...s,
      in: new Date(s.check_in_at),
      out: s.check_out_at ? new Date(s.check_out_at) : null,
      hours: Number(s.hours),
      ping_count: Number(s.ping_count),
      check_out_reason: s.check_out_reason?.replace(/_/g, " ") ?? (s.check_out_at ? "" : "on duty"),
    });
  }
  style(at);

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="xl-properties-report_${range.from}_to_${range.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
