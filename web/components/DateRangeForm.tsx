export function DateRangeForm({ from, to, children }: { from: string; to: string; children?: React.ReactNode }) {
  return (
    <form className="row" method="get" style={{ marginBottom: "1rem" }}>
      <label className="muted">From</label>
      <input type="date" name="from" defaultValue={from} />
      <label className="muted">To</label>
      <input type="date" name="to" defaultValue={to} />
      <button className="secondary">Apply</button>
      {children}
    </form>
  );
}
