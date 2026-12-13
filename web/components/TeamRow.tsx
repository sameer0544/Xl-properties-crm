"use client";

import { useState, useTransition } from "react";
import { updateTeamMember } from "@/app/actions";
import type { Profile } from "@/lib/types";

export function TeamRow({ member, isSelf, checkedIn }: { member: Profile; isSelf: boolean; checkedIn: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Parameters<typeof updateTeamMember>[1]) =>
    start(async () => {
      const r = await updateTeamMember(member.id, patch);
      setError(r.ok ? null : r.error);
    });

  return (
    <tr style={{ opacity: member.active ? 1 : 0.5 }}>
      <td>{member.full_name}{isSelf && <span className="muted"> (you)</span>}{error && <div className="error">{error}</div>}</td>
      <td>{member.email}</td>
      <td>{member.phone ?? "—"}</td>
      <td>
        <select value={member.role} disabled={pending || isSelf} onChange={(e) => update({ role: e.target.value as Profile["role"] })}>
          <option value="agent">Agent</option>
          <option value="admin">Admin</option>
        </select>
      </td>
      <td><input type="checkbox" checked={member.is_field_staff} disabled={pending} onChange={(e) => update({ is_field_staff: e.target.checked })} /></td>
      <td>{member.is_field_staff ? (checkedIn ? <span className="success">Checked in</span> : <span className="muted">Off duty</span>) : "—"}</td>
      <td><input type="checkbox" checked={member.active} disabled={pending || isSelf} onChange={(e) => update({ active: e.target.checked })} /></td>
    </tr>
  );
}
