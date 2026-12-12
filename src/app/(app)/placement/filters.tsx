import type { PlacementData } from "./data";

/** Partner, programme and batch filters, shared by both placement pages. */
export function PlacementFilters({ d, keep }: { d: PlacementData; keep?: Record<string, string> }) {
  return (
    <form className="card small" aria-label="Filter students" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
      {Object.entries(keep ?? {}).filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label>Partner <select name="partner" defaultValue={d.filters.partner}>
        <option value="">All</option>
        {d.partners.map((p) => <option key={p} value={p}>{p}</option>)}
      </select></label>
      <label>Programme <select name="programme" defaultValue={d.filters.programme}>
        <option value="">All</option>
        {d.programmes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Batch <select name="batch" defaultValue={d.filters.batch}>
        <option value="">All</option>
        {d.allBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      <button className="btn secondary" type="submit">Show</button>
    </form>
  );
}
