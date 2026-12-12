import type { BatchReport } from "@/lib/report";

/**
 * One stacked bar per batch: students ready for placement, on track, and at
 * risk. Status colours always come with a legend, a count in words and a hover
 * title, so colour never carries the meaning alone. The numbers are also in the
 * table under the bars, for screen readers and printing.
 */
export type BatchBar = { id: string; name: string; href?: string; ready: number; onTrack: number; atRisk: number; attendance: number | null };

export function batchBars(reports: BatchReport[], href?: (id: string) => string): BatchBar[] {
  return reports.map((r) => {
    const ready = r.lines.filter((l) => l.student.placementReady).length;
    const atRisk = r.lines.filter((l) => !l.student.placementReady && l.risks.length > 0).length;
    return {
      id: r.batchId, name: r.batchName, href: href?.(r.batchId),
      ready, atRisk, onTrack: r.lines.length - ready - atRisk, attendance: r.avgAttendance,
    };
  });
}

const PARTS = [
  { key: "ready", label: "Ready for placement", cls: "seg-ready" },
  { key: "onTrack", label: "On track", cls: "seg-ok" },
  { key: "atRisk", label: "At risk", cls: "seg-risk" },
] as const;

export function BatchChart({ bars, title = "Students by batch" }: { bars: BatchBar[]; title?: string }) {
  if (!bars.length) return null;
  const max = Math.max(1, ...bars.map((b) => b.ready + b.onTrack + b.atRisk));
  return (
    <figure className="batch-chart" aria-labelledby="batch-chart-title">
      <figcaption id="batch-chart-title" className="batch-chart-head">
        <h2 style={{ margin: 0 }}>{title}</h2>
        <ul className="chart-legend" aria-hidden="true">
          {PARTS.map((p) => <li key={p.key}><span className={`swatch ${p.cls}`} />{p.label}</li>)}
        </ul>
      </figcaption>
      <div className="batch-rows">
        {bars.map((b) => {
          const total = b.ready + b.onTrack + b.atRisk;
          return (
            <div key={b.id} className="batch-row">
              <div className="batch-row-name">{b.href ? <a href={b.href}>{b.name}</a> : b.name}</div>
              <div className="batch-row-bar" aria-hidden="true" style={{ width: `${(100 * total) / max}%` }}>
                {PARTS.map((p) => b[p.key] > 0 && (
                  <span key={p.key} className={`seg ${p.cls}`} style={{ flexGrow: b[p.key] }}
                    title={`${b.name}: ${b[p.key]} ${p.label.toLowerCase()}`} />
                ))}
              </div>
              <div className="batch-row-text small muted">
                {total} students · {b.ready} ready · {b.atRisk} at risk
                {b.attendance != null && ` · ${b.attendance}% attendance`}
              </div>
            </div>
          );
        })}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th>Batch</th><th>Ready</th><th>On track</th><th>At risk</th><th>Attendance</th></tr></thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.id}><td>{b.name}</td><td>{b.ready}</td><td>{b.onTrack}</td><td>{b.atRisk}</td><td>{b.attendance == null ? "–" : `${b.attendance}%`}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
