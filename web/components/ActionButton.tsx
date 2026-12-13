"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";

/** Button that runs a server action and shows its result inline. */
export function ActionButton({
  action, label, className, confirm,
}: { action: () => Promise<ActionResult>; label: string; className?: string; confirm?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="row">
      <button
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => {
            const r = await action();
            setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error });
          });
        }}
      >
        {pending ? "…" : label}
      </button>
      {msg && <span className={msg.ok ? "success" : "error"}>{msg.text}</span>}
    </span>
  );
}
