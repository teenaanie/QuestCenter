import { PagedTable } from "../paged";
import { FoldCard } from "../fold-card";
import { formatDate } from "@/lib/data";
import { submissionLabel, type Submission } from "@/lib/tracking";

type Row = {
  id: string; title: string; dueAt: string | null; maxPoints: number | null;
  sub: Submission | null;
};

/** One student's assignments: what is handed in, the scores, and what is still pending. */
export function pendingOf(rows: Row[]) {
  return rows.filter((a) => !a.sub || a.sub.state === "assigned" || a.sub.state === "missing");
}

export function StudentAssignmentsCard({ rows, now, batchName }: { rows: Row[]; now: number; batchName: string }) {
  const pending = pendingOf(rows);
  const scored = rows.filter((a) => a.sub?.grade != null && a.maxPoints);
  const avg = scored.length ? Math.round(scored.reduce((t, a) => t + (100 * a.sub!.grade!) / a.maxPoints!, 0) / scored.length) : null;
  const handedIn = rows.length - pending.length;
  return (
    <FoldCard id="student-assignments" title={`Assignments · ${batchName}`} defaultOpen>
      {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No assignments in this batch yet.</p> : (
        <>
          <p style={{ margin: 0 }}>
            <span className="chip ok">{handedIn} of {rows.length} handed in</span>{" "}
            {pending.length > 0 && <span className="chip warn">{pending.length} pending</span>}{" "}
            {avg != null && <span className="chip">Average {avg}% over {scored.length} marked</span>}
          </p>
          <PagedTable head={<thead><tr><th>Assignment</th><th>Due</th><th>Status</th><th>Score</th></tr></thead>}
            rows={rows.map((a) => {
              const l = submissionLabel(a.sub, a.dueAt, now);
              return (
                <tr key={a.id}>
                  <td>{a.title}</td>
                  <td className="small">{a.dueAt ? formatDate(a.dueAt.slice(0, 10)) : "–"}</td>
                  <td><span className={`chip ${l.tone}`}>{l.text}</span></td>
                  <td className="small">{a.sub?.grade != null && a.maxPoints ? `${a.sub.grade}/${a.maxPoints}` : "–"}</td>
                </tr>
              );
            })} />
        </>
      )}
    </FoldCard>
  );
}
