import Link from "next/link";
import { monthLabel, shiftMonth, MARK_SHORT, MARK_TEXT, monthPercent, type Mark, type Month } from "@/lib/month";

export { monthPercent, type Mark };

/** Previous / month picker / next, keeping the other query values. */
export function MonthNav({ month, base, min, max, extra = {} }: {
  month: Month; base: string; min: Month; max: Month; extra?: Record<string, string>;
}) {
  const href = (m: Month) => `${base}?${new URLSearchParams({ ...extra, month: m }).toString()}`;
  const prev = shiftMonth(month, -1), next = shiftMonth(month, 1);
  return (
    <div className="month-nav">
      {prev >= min ? <Link className="btn secondary small-btn" href={href(prev)} aria-label={`Previous month, ${monthLabel(prev)}`}>← {monthLabel(prev)}</Link>
        : <span className="btn secondary small-btn" aria-disabled="true">←</span>}
      <form className="month-pick" action={base}>
        {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="sr-only" htmlFor="month-pick">Month</label>
        <input id="month-pick" type="month" name="month" defaultValue={month} min={min} max={max} />
        <button className="btn secondary small-btn" type="submit">Go</button>
      </form>
      {next <= max ? <Link className="btn secondary small-btn" href={href(next)} aria-label={`Next month, ${monthLabel(next)}`}>{monthLabel(next)} →</Link>
        : <span className="btn secondary small-btn" aria-disabled="true">→</span>}
    </div>
  );
}

export function MarkLegend() {
  return (
    <p className="small muted mark-legend" style={{ margin: 0 }}>
      {(Object.keys(MARK_SHORT) as Mark[]).map((m) => (
        <span key={m}><span className={`mark mark-${m}`}>{MARK_SHORT[m]}</span> {MARK_TEXT[m]}</span>
      ))}
      <span><span className="mark mark-none">·</span> Not taken yet</span>
    </p>
  );
}

const dayHead = (d: string) => {
  const t = new Date(d + "T00:00:00Z");
  return { day: t.getUTCDate(), wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][t.getUTCDay()] };
};

/** Students down the side, the month's class days across the top. A day opens its register. */
export function MonthGrid({ batchId, days, students, marks }: {
  batchId: string;
  days: { date: string; taken: boolean }[];
  students: { id: string; name: string }[];
  marks: Map<string, Map<string, Mark>>; // date -> student -> mark
}) {
  if (!days.length) return <p className="notice info" style={{ margin: 0 }}>No classes this month.</p>;
  return (
    <div className="table-wrap month-wrap">
      <table className="table month-grid">
        <thead>
          <tr>
            <th scope="col" className="sticky-col">Student</th>
            {days.map((d) => {
              const h = dayHead(d.date);
              return (
                <th key={d.date} scope="col" className="day-col">
                  <Link href={`/batch/${batchId}/attendance?date=${d.date}`} title={d.taken ? `Open the register for ${d.date}` : `Take attendance for ${d.date}`}>
                    <span className="small muted">{h.wd}</span><br />{h.day}
                  </Link>
                </th>
              );
            })}
            <th scope="col">Month</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s) => {
            const row = days.map((d) => marks.get(d.date)?.get(s.id));
            const p = monthPercent(row);
            return (
              <tr key={s.id}>
                <th scope="row" className="sticky-col">{s.name}</th>
                {days.map((d, i) => {
                  const m = row[i];
                  return (
                    <td key={d.date} className="day-col">
                      {m ? <span className={`mark mark-${m}`} title={MARK_TEXT[m]}>{MARK_SHORT[m]}</span>
                        : <span className="mark mark-none" title={d.taken ? "Not marked" : "Not taken yet"}>·</span>}
                    </td>
                  );
                })}
                <td>{p == null ? <span className="muted">–</span> : `${p}%`}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="sticky-col small">Attended</th>
            {days.map((d) => {
              const day = marks.get(d.date);
              const came = students.filter((s) => { const m = day?.get(s.id); return m === "present" || m === "late"; }).length;
              return <td key={d.date} className="day-col small">{d.taken ? `${came}/${students.length}` : "–"}</td>;
            })}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
