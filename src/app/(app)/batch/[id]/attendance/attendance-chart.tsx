/**
 * Attendance % month by month: one thin bar per month, its value written on
 * top, the month and number of students underneath. Months with no classes
 * show a dash and no bar. The same numbers are in the table under the chart.
 */
export function AttendanceChart({ stats }: {
  stats: { month: string; label: string; classes: number; students: number; pct: number | null }[];
}) {
  return (
    <div className="att-chart" role="img"
      aria-label={`Attendance by month: ${stats.map((m) => `${m.label} ${m.pct == null ? "no classes" : `${m.pct}%`}`).join(", ")}`}>
      <div className="att-plot">
        {[100, 75, 50, 25].map((g) => <div key={g} className="att-grid" style={{ bottom: `${g}%` }}><span>{g}%</span></div>)}
        {stats.map((m) => (
          <div key={m.month} className="att-col"
            title={`${m.label}: ${m.pct == null ? "no classes" : `${m.pct}% attendance`} · ${m.students} students · ${m.classes} classes`}>
            {m.pct != null && <span className={`att-bar${m.pct < 75 ? " low" : ""}`} style={{ height: `${Math.max(m.pct, 1)}%` }} />}
            <span className="att-val" style={{ bottom: `${m.pct ?? 0}%` }}>{m.pct == null ? "–" : `${m.pct}%`}</span>
          </div>
        ))}
      </div>
      <div className="att-axis">
        {stats.map((m) => (
          <div key={m.month} className="att-tick">
            <span>{m.label.slice(0, 3)} {m.label.slice(-2)}</span>
            <span className="muted">{m.students} st.</span>
          </div>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        <span className="att-key" /> attendance at or above 75% · <span className="att-key low" /> below 75%
      </p>
    </div>
  );
}
