import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { todayIST } from "@/lib/schedule";
import type { PlanView } from "@/lib/plans";
import { fmt } from "./fmt";

type Cell = "done" | "in_progress" | "behind" | "current" | "upcoming";
const CELL: Record<Cell, { mark: string; text: string }> = {
  done: { mark: "✓", text: "Done" },
  in_progress: { mark: "…", text: "Working on it" },
  behind: { mark: "!", text: "Should be done by now" },
  current: { mark: "●", text: "This week's unit" },
  upcoming: { mark: "", text: "Coming up" },
};

/**
 * Every student against every unit of the approved batch plan, in one view:
 * done, working on it, behind (its dates have passed) or coming up.
 * One query for all progress rows; the access rules limit it to this batch's students.
 */
export async function ProgressGrid({ plan, batchId, students, ownPlans }: {
  plan: PlanView;
  batchId: string;
  students: { id: string; name: string }[];
  ownPlans: Set<string>;
}) {
  const supabase = await createClient();
  const { data } = plan.units.length && students.length
    ? await supabase.from("plan_progress").select("student_id, unit_id, status")
      .in("unit_id", plan.units.map((u) => u.id)).in("student_id", students.map((s) => s.id)).limit(20000)
    : { data: [] };
  const progress = new Map((data ?? []).map((r) => [`${r.student_id}:${r.unit_id}`, r.status as "done" | "in_progress"]));
  const today = todayIST();
  const unitWord = plan.cadence === "weekly" ? "Week" : "Month";

  const cell = (studentId: string, u: PlanView["units"][number]): Cell => {
    const p = progress.get(`${studentId}:${u.id}`);
    if (p === "done") return "done";
    if (p === "in_progress") return u.slot.endsOn < today ? "behind" : "in_progress";
    if (u.slot.endsOn < today) return "behind";
    if (u.slot.startsOn <= today) return "current";
    return "upcoming";
  };

  return (
    <section className="card stack" aria-labelledby="progress-h">
      <div className="list-head">
        <h2 id="progress-h" style={{ margin: 0 }}>Progress</h2>
        <span className="small muted">Each student against the approved plan</span>
      </div>
      <p className="small muted mark-legend" style={{ margin: 0 }}>
        {(Object.keys(CELL) as Cell[]).map((c) => (
          <span key={c}><span className={`mark plan-${c}`}>{CELL[c].mark || "·"}</span> {CELL[c].text}</span>
        ))}
      </p>
      <div className="table-wrap month-wrap">
        <table className="table month-grid">
          <thead>
            <tr>
              <th scope="col" className="sticky-col">Student</th>
              {plan.units.map((u) => (
                <th key={u.id} scope="col" className="day-col" title={`${u.title} · ${fmt(u.slot.startsOn)} to ${fmt(u.slot.endsOn)}`}>
                  <span className="small muted">{unitWord}</span><br />{u.seq}
                </th>
              ))}
              <th scope="col">Done</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const cells = plan.units.map((u) => cell(s.id, u));
              const done = cells.filter((c) => c === "done").length;
              const behind = cells.filter((c) => c === "behind").length;
              return (
                <tr key={s.id}>
                  <th scope="row" className="sticky-col">
                    {s.name}
                    {ownPlans.has(s.id) && <> <Link className="small" href={`/batch/${batchId}/plan/student/${s.id}`}>own plan</Link></>}
                  </th>
                  {cells.map((c, i) => (
                    <td key={plan.units[i].id} className="day-col">
                      <span className={`mark plan-${c}`} title={`${unitWord} ${plan.units[i].seq}: ${CELL[c].text}`}>{CELL[c].mark || "·"}</span>
                    </td>
                  ))}
                  <td className="small">{done}/{plan.units.length}{behind > 0 && <> · <span className="chip risk">{behind} behind</span></>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Students mark units done on their own plan page. Students with their own adjusted plan are shown against the batch plan here.</p>
    </section>
  );
}
