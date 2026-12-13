import { requireAdmin } from "@/lib/auth";
import type { LiveLocation, Profile } from "@/lib/types";
import LiveMap from "@/components/LiveMapLoader";
import { ActionButton } from "@/components/ActionButton";
import { forceCheckOut } from "@/app/actions";
import { fmtDateTime } from "@/lib/dates";

// Default map centre when nobody is checked in. Adjust to the agency's city.
const DEFAULT_CENTER: [number, number] = [25.2048, 55.2708];

export default async function LiveMapPage() {
  const { supabase } = await requireAdmin();
  const [{ data: locations }, { data: sessions }, { data: staff }] = await Promise.all([
    supabase.from("staff_live_locations").select("*"),
    supabase.from("attendance_sessions").select("user_id, check_in_at").is("check_out_at", null),
    supabase.from("profiles").select("id, full_name").eq("is_field_staff", true),
  ]);
  const names = Object.fromEntries(((staff ?? []) as Pick<Profile, "id" | "full_name">[]).map((p) => [p.id, p.full_name]));

  return (
    <>
      <h1>Live map</h1>
      <p className="muted">
        Shows field staff only while they are checked in during work hours. Positions disappear at check-out.
      </p>
      <div className="panel row">
        <b>Checked in:</b>
        {(sessions ?? []).length === 0 && <span className="muted">nobody right now</span>}
        {(sessions ?? []).map((s) => (
          <span key={s.user_id} className="row badge" style={{ padding: ".25rem .6rem" }}>
            {names[s.user_id] ?? "Staff"} · since {fmtDateTime(s.check_in_at)}
            <ActionButton action={forceCheckOut.bind(null, s.user_id)} label="Check out" className="secondary" confirm="Force check-out?" />
          </span>
        ))}
      </div>
      <LiveMap initial={(locations ?? []) as LiveLocation[]} names={names} center={DEFAULT_CENTER} />
    </>
  );
}
