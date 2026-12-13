"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { assignLeads } from "@/app/actions";
import { STATUS_LABEL, type Lead, type Profile } from "@/lib/types";
import { fmtDateTime } from "@/lib/dates";

export function LeadsTable({ leads, agents, isAdmin }: { leads: Lead[]; agents: Profile[]; isAdmin: boolean }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkAgent, setBulkAgent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const names = new Map(agents.map((a) => [a.id, a.full_name]));

  const assign = (ids: string[], agentId: string) =>
    start(async () => {
      setError(null);
      const r = await assignLeads(ids, agentId || null);
      if (!r.ok) setError(r.error);
      else setSelected(new Set());
    });

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  return (
    <div className="panel">
      {isAdmin && (
        <div className="row" style={{ marginBottom: ".75rem" }}>
          <span className="muted">{selected.size} selected</span>
          <select value={bulkAgent} onChange={(e) => setBulkAgent(e.target.value)}>
            <option value="">— Unassign —</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
          </select>
          <button disabled={!selected.size || pending} onClick={() => assign([...selected], bulkAgent)}>
            Assign selected
          </button>
          {error && <span className="error">{error}</span>}
        </div>
      )}
      <table>
        <thead>
          <tr>
            {isAdmin && (
              <th>
                <input
                  type="checkbox"
                  checked={leads.length > 0 && selected.size === leads.length}
                  onChange={(e) => setSelected(e.target.checked ? new Set(leads.map((l) => l.id)) : new Set())}
                />
              </th>
            )}
            <th>Received</th><th>Name</th><th>Phone</th><th>Campaign / source</th><th>Status</th>
            <th>{isAdmin ? "Assigned to" : "Follow-up"}</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              {isAdmin && <td><input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} /></td>}
              <td className="muted">{fmtDateTime(l.lead_created_at)}</td>
              <td><Link href={`/leads/${l.id}`}>{l.full_name || "(no name)"}</Link></td>
              <td>{l.phone ? <a href={`tel:${l.phone}`}>{l.phone}</a> : "—"}</td>
              <td>{l.meta_campaign_name ?? l.source}</td>
              <td><span className={`badge ${l.status}`}>{STATUS_LABEL[l.status]}</span></td>
              <td>
                {isAdmin ? (
                  <select
                    value={l.assigned_to ?? ""}
                    disabled={pending}
                    onChange={(e) => assign([l.id], e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
                    {l.assigned_to && !names.has(l.assigned_to) && <option value={l.assigned_to}>(inactive user)</option>}
                  </select>
                ) : fmtDateTime(l.next_follow_up_at)}
              </td>
            </tr>
          ))}
          {!leads.length && <tr><td colSpan={7} className="muted">No leads match.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
