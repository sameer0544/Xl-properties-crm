"use client";

import { useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";

/** <form> wrapper for server actions that return ActionResult. */
export function ResultForm({
  action, children, resetOnSuccess, className,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  resetOnSuccess?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await action(fd);
          setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error });
          if (r.ok && resetOnSuccess) ref.current?.reset();
        });
      }}
    >
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: "contents" }}>
        {children}
      </fieldset>
      {msg && <div className={msg.ok ? "success" : "error"} style={{ marginTop: ".5rem" }}>{msg.text}</div>}
    </form>
  );
}
