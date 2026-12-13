import { requireAdmin } from "@/lib/auth";
import type { Profile } from "@/lib/types";
import { ResultForm } from "@/components/ResultForm";
import { TeamRow } from "@/components/TeamRow";
import { createTeamMember } from "@/app/actions";

export default async function TeamPage() {
  const { supabase, user } = await requireAdmin();
  const [{ data: members }, { data: open }] = await Promise.all([
    supabase.from("profiles").select("*").order("active", { ascending: false }).order("full_name"),
    supabase.from("attendance_sessions").select("user_id").is("check_out_at", null),
  ]);
  const checkedIn = new Set((open ?? []).map((s) => s.user_id));

  return (
    <>
      <h1>Team</h1>
      <div className="panel">
        <h2>Add team member</h2>
        <ResultForm action={createTeamMember} resetOnSuccess>
          <div className="row">
            <input name="full_name" placeholder="Full name" required />
            <input name="email" type="email" placeholder="Email" required />
            <input name="phone" placeholder="Phone" />
            <label className="row"><input type="checkbox" name="is_field_staff" /> Field staff (location tracked while checked in)</label>
            <button>Create account</button>
          </div>
        </ResultForm>
      </div>
      <div className="panel">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Field staff</th><th>Status</th><th>Active</th></tr></thead>
          <tbody>
            {((members ?? []) as Profile[]).map((m) => (
              <TeamRow key={m.id} member={m} isSelf={m.id === user.id} checkedIn={checkedIn.has(m.id)} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
