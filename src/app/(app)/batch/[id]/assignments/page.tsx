import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole, HOME } from "@/lib/session";
import { visibleStudents, nowMs } from "@/lib/data";
import { getBatch } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";
import { courseworkForBatch, submissionLabel } from "@/lib/tracking";
import { ActionForm } from "../../../action-form";
import { remindNow } from "./actions";
import { assignmentWhatsApp } from "@/lib/notify/text";
import { waLink } from "@/lib/whatsapp";

export const metadata: Metadata = { title: "Assignments" };
export const instant = false;

function due(iso: string | null) {
  if (!iso) return "No due date";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

export default async function AssignmentsPage({ params }: PageProps<"/batch/[id]/assignments">) {
  const me = await requireRole("teacher", "ops", "super_admin", "placement");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const [students, { items, subs }, now] = await Promise.all([visibleStudents({ batchId: batch.id }), courseworkForBatch(batch.id), nowMs()]);
  const sample = items.some((i) => i.source === "sample");
  const fromClassroom = items.some((i) => i.source === "classroom");
  const { data: cs } = fromClassroom
    ? await (await createClient()).from("classroom_sync").select("last_synced_at, counts").eq("batch_id", batch.id).maybeSingle()
    : { data: null };
  const counts = (cs?.counts ?? {}) as { matched?: number; students?: number; unmatched?: number };
  // One row per student, one cell per assignment, worked out once.
  const grid = students.map((st) => {
    const cells = items.map((c) => {
      const sub = subs.get(`${c.id}:${st.studentId}`) ?? null;
      const l = submissionLabel(sub, c.dueAt, now);
      const handed = !!sub && (sub.state === "turned_in" || sub.state === "returned" || sub.grade != null);
      return { ...l, handed, late: !!sub?.late, score: sub?.grade ?? null, pct: sub?.grade != null && c.maxPoints ? (100 * sub.grade) / c.maxPoints : null };
    });
    const dueCount = items.filter((c) => c.dueAt && Date.parse(c.dueAt) < now).length;
    const pcts = cells.map((c) => c.pct).filter((v): v is number => v != null);
    return {
      id: st.studentId, name: st.name, cells,
      handed: cells.filter((c) => c.handed).length, due: dueCount,
      missing: cells.filter((c) => c.tone === "risk").length,
      avg: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
    };
  });
  // Month bands over the assignment columns, by due date.
  const months: { label: string; count: number }[] = [];
  for (const c of items) {
    const label = c.dueAt ? new Date(c.dueAt).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : "No due date";
    const last = months[months.length - 1];
    if (last && last.label === label) last.count++; else months.push({ label, count: 1 });
  }

  const canRemind = me.role !== "placement";
  // Every assignment that someone still hasn't handed in can be reminded, newest due date first.
  // Only students Classroom shows as not handed in can be reminded (the same rule the database uses).
  // Ones due or overdue within 2 weeks are shown up front; older overdue ones sit under "Earlier assignments".
  const waitingFor = items.map((c) => ({
    c,
    waiting: students.filter((st) => { const sub = subs.get(`${c.id}:${st.studentId}`); return !!sub && (sub.state === "assigned" || sub.state === "missing"); }).length,
  })).filter(({ waiting }) => waiting > 0);
  const isNear = (c: { dueAt: string | null }) => !c.dueAt || Math.abs(Date.parse(c.dueAt) - now) < 14 * 86400000;
  const remindable = waitingFor.filter(({ c }) => isNear(c));
  const earlier = waitingFor
    .filter(({ c }) => !isNear(c) && Date.parse(c.dueAt!) < now)
    .sort((a, b) => Date.parse(b.c.dueAt!) - Date.parse(a.c.dueAt!));
  const remindRow = ({ c, waiting }: (typeof waitingFor)[number]) => (
    <li key={c.id} className="remind-row">
      <div>
        <strong>{c.title}</strong>
        <div className="small muted">{c.dueAt ? `Due ${due(c.dueAt)}` : "No due date in Classroom"} · {waiting} not handed in</div>
      </div>
      <div className="form-actions">
        <ActionForm action={remindNow} hidden={{ coursework: c.id }} label="Remind now" pendingLabel="Sending…"
          confirm={`Send a reminder to the ${waiting} ${waiting === 1 ? "student" : "students"} who haven't handed in "${c.title}"?`} />
        <a className="btn secondary" target="_blank" rel="noopener noreferrer"
          href={waLink(null, assignmentWhatsApp({ title: c.title, dueAt: c.dueAt, batchName: batch.name, sender: me.name.split(" ")[0] }))}>
          WhatsApp message ↗
        </a>
      </div>
    </li>
  );

  return (
    <>
      <div>
        <p className="small muted"><Link href={HOME[me.role]}>← Back</Link></p>
        <h1>Assignments</h1>
        <p className="muted">{batch.name}. Copied from Google Classroom; QuestConnect never changes anything in Classroom.</p>
        {fromClassroom && cs && (
          <p className="notice info">
            From Google Classroom, last synced {cs.last_synced_at ? new Date(cs.last_synced_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST" : "never"}.
            {" "}{counts.matched ?? 0} of {counts.students ?? 0} Classroom students are matched to this batch; hand-ins and marks show only for them.
            {counts.unmatched ? <> {counts.unmatched} need linking: <Link href={`/batch/${batch.id}/classroom`}>add them from Classroom</Link>.</> : null}
            {" "}Marks appear once the teacher returns the work in Classroom.
          </p>
        )}
        {sample && <p className="notice info">These are sample assignments. Real ones appear here once the batch&apos;s Google Classroom is connected (<Link href={`/batch/${batch.id}/classroom`}>Google Classroom sync</Link>).</p>}
      </div>
      {canRemind && (remindable.length > 0 || earlier.length > 0) && (
        <section className="card stack" aria-labelledby="remind" style={{ gap: 8 }}>
          <div className="list-head">
            <h2 id="remind" style={{ margin: 0 }}>Remind students</h2>
            <span className="small muted">Automatic reminders also go out before each due date</span>
          </div>
          {remindable.length > 0 && (
            <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
              {remindable.map(remindRow)}
            </ul>
          )}
          {earlier.length > 0 && (
            <details className="remind-older" open={remindable.length === 0}>
              <summary>Earlier assignments with students still to hand in ({earlier.length})</summary>
              <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
                {earlier.map(remindRow)}
              </ul>
            </details>
          )}
        </section>
      )}
      {items.length === 0 ? <p className="card muted">No assignments yet.</p> : (
        <section className="card stack" aria-labelledby="term">
          <div className="list-head">
            <h2 id="term" style={{ margin: 0 }}>Term view</h2>
            <span className="small muted">{items.length} assignments · {students.length} students</span>
          </div>
          <p className="small muted mark-legend" style={{ margin: 0 }}>
            <span><span className="chip ok">8/10</span> score</span>
            <span><span className="chip ok">Handed in</span></span>
            <span><span className="chip warn">Late</span></span>
            <span><span className="chip risk">Missing</span></span>
            <span><span className="chip">To do</span> not due yet</span>
          </p>
          <div className="table-wrap month-wrap">
            <table className="table month-grid term-grid">
              <thead>
                <tr>
                  <th scope="col" className="sticky-col">Student</th>
                  {months.map((m) => <th key={m.label} colSpan={m.count} scope="colgroup" className="month-band">{m.label}</th>)}
                  <th scope="col" rowSpan={2}>Handed in</th>
                  <th scope="col" rowSpan={2}>Average</th>
                </tr>
                <tr>
                  <th scope="col" className="sticky-col" aria-hidden="true" />
                  {items.map((c) => <th key={c.id} scope="col" title={c.title} className="term-col">{c.title.split(":")[0]}<div className="small muted">due {due(c.dueAt)}</div></th>)}
                </tr>
              </thead>
              <tbody>
                {grid.map((r) => (
                  <tr key={r.id}>
                    <th scope="row" className="sticky-col">{r.name}</th>
                    {r.cells.map((cell, i) => (
                      <td key={items[i].id} className="term-col small">
                        {cell.score != null
                          ? <span className={`chip ${cell.late ? "warn" : "ok"}`} title={cell.late ? "Marked, handed in late" : "Marked"}>{cell.score}/{items[i].maxPoints}</span>
                          : <span className={`chip ${cell.tone}`}>{cell.text === "Handed in late" ? "Late" : cell.text}</span>}
                      </td>
                    ))}
                    <td className="small">{r.handed}/{r.due}{r.missing > 0 && <> · <span className="chip risk">{r.missing} missing</span></>}</td>
                    <td className="small">{r.avg == null ? <span className="muted">–</span> : `${r.avg}%`}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="sticky-col small">Handed in</th>
                  {items.map((c, i) => <td key={c.id} className="term-col small">{grid.filter((r) => r.cells[i].handed).length}/{grid.length}</td>)}
                  <td /><td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
