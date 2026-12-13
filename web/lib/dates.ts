/** Parse ?from=YYYY-MM-DD&to=YYYY-MM-DD, defaulting to the last 30 days. */
export function dateRange(sp: { from?: string; to?: string }) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date();
  const to = sp.to && iso.test(sp.to) ? sp.to : today.toISOString().slice(0, 10);
  const fromDefault = new Date(today.getTime() - 29 * 86400_000).toISOString().slice(0, 10);
  const from = sp.from && iso.test(sp.from) ? sp.from : fromDefault;
  // Inclusive end: compare with < (to + 1 day)
  const toExclusive = new Date(new Date(to + "T00:00:00Z").getTime() + 86400_000).toISOString();
  return { from, to, fromIso: new Date(from + "T00:00:00Z").toISOString(), toExclusive };
}

export const fmtDateTime = (s: string | null) =>
  s ? new Date(s).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
