import type { PlacementInterview } from "@/lib/tracking";

// The furthest each student has got in their job search, as a funnel of
// single-colour bars with the count at the tip. A student is counted once, at
// their furthest stage reached so far (a later "not selected" doesn't undo it).
const FUNNEL = [
  { key: "applied", label: "Applied", from: ["applied", "interviewed", "next_round", "offer", "placed", "left_job", "declined", "offer_withdrawn", "not_selected"] },
  { key: "interviewed", label: "Interviewed", from: ["interviewed", "next_round", "offer", "placed", "left_job", "declined", "offer_withdrawn", "not_selected"] },
  { key: "next_round", label: "Next round", from: ["next_round", "offer", "placed", "left_job", "declined", "offer_withdrawn"] },
  { key: "offer", label: "Got an offer", from: ["offer", "placed", "left_job", "declined", "offer_withdrawn"] },
  { key: "placed", label: "Placed", from: ["placed", "left_job"] },
] as const;

export function StageChart({ interviews }: { interviews: PlacementInterview[] }) {
  const stagesOf = new Map<string, Set<string>>();
  for (const i of interviews) stagesOf.set(i.studentId, (stagesOf.get(i.studentId) ?? new Set()).add(i.stage));
  const rows = FUNNEL.map((f) => ({
    ...f,
    n: [...stagesOf.values()].filter((set) => [...set].some((s) => (f.from as readonly string[]).includes(s))).length,
  }));
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!stagesOf.size) return <p className="muted small" style={{ margin: 0 }}>No job interviews logged yet.</p>;
  return (
    <figure className="stage-chart" style={{ margin: 0 }}>
      <figcaption className="small muted">Students by the furthest stage reached ({stagesOf.size} students with job interviews)</figcaption>
      <div className="stage-rows" aria-hidden="true">
        {rows.map((r) => (
          <div key={r.key} className="stage-row" title={`${r.label}: ${r.n} students`}>
            <span className="stage-label">{r.label}</span>
            <span className="stage-track"><span className="stage-bar" style={{ width: `${(100 * r.n) / max}%` }} /></span>
            <span className="stage-n">{r.n}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>Students by furthest job stage</caption>
        <tbody>{rows.map((r) => <tr key={r.key}><th>{r.label}</th><td>{r.n}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
