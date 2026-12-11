import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches, formatDate, todayIST } from "@/lib/data";
import { attendanceThreshold } from "@/lib/tracking";
import { addDays } from "@/lib/schedule";
import { NoBatch } from "../no-batch";

export const metadata: Metadata = { title: "My attendance" };
export const instant = false;

type Status = "present" | "late" | "absent" | "excused";
const LABEL: Record<Status, { text: string; tone: "ok" | "warn" | "risk" | "" }> = {
  present: { text: "Present", tone: "ok" },
  late: { text: "Late", tone: "warn" },
  absent: { text: "Absent", tone: "risk" },
  excused: { text: "Excused", tone: "" },
};

/** Late counts as attended; excused classes are left out (same rule as the teacher's register). */
function percent(rows: { status: Status | null }[]) {
  const counted = rows.filter((r) => r.status && r.status !== "excused");
  if (!counted.length) return null;
  return Math.round((counted.filter((r) => r.status === "present" || r.status === "late").length / counted.length) * 100);
}

export default async function MyAttendance() {
  const me = await requireRole("student");
  const [batches, today, threshold] = await Promise.all([visibleBatches(), todayIST(), attendanceThreshold()]);
  const batch = batches[0];
  if (!batch) return <NoBatch firstName={me.name.split(" ")[0]} />;

  const supabase = await createClient();
  // The access rules return only this student's own marks.
  const { data, error } = await supabase.from("attendance_session")
    .select("id, held_on, topic, attendance_mark(student_id, status)")
    .eq("batch_id", batch.id).order("held_on", { ascending: false }).limit(400);
  if (error) throw new Error(`Couldn't load attendance (${error.code})`);

  const rows = (data ?? []).map((s) => {
    const mark = ((s.attendance_mark ?? []) as { student_id: string; status: Status }[]).find((m) => m.student_id === me.profileId);
    return { id: s.id, date: s.held_on as string, topic: s.topic as string | null, status: (mark?.status ?? null) as Status | null };
  });
  const since = addDays(today, -28);
  const overall = percent(rows);
  const recent = percent(rows.filter((r) => r.date >= since));

  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        <h1 style={{ margin: 0 }}>My attendance</h1>
        <p className="muted" style={{ margin: 0 }}>{batch.name}. Late counts as attended; excused classes are left out.</p>
      </div>

      <section className="grid cols-2">
        <div className="card stack">
          <h2>Last 4 weeks</h2>
          {recent == null ? <p className="muted small" style={{ margin: 0 }}>No classes recorded in the last 4 weeks.</p> : (
            <p style={{ margin: 0 }}><span className={`chip ${recent < threshold ? "risk" : "ok"}`} style={{ fontSize: "1.2rem" }}>{recent}%</span></p>
          )}
          {recent != null && recent < threshold && (
            <p className="small" style={{ margin: 0 }}>Below {threshold}%. Try to come to every class this week. If something is stopping you, use Talk to Us.</p>
          )}
        </div>
        <div className="card stack">
          <h2>Whole course so far</h2>
          {overall == null ? <p className="muted small" style={{ margin: 0 }}>No classes recorded yet.</p> : (
            <p style={{ margin: 0 }}><span className={`chip ${overall < threshold ? "risk" : "ok"}`} style={{ fontSize: "1.2rem" }}>{overall}%</span>
              <span className="small muted"> · {rows.length} class{rows.length === 1 ? "" : "es"}</span></p>
          )}
        </div>
      </section>

      <section className="card stack">
        <h2>Every class</h2>
        {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Your teacher hasn&apos;t taken attendance yet.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Topic</th><th>You were</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDate(r.date)}</td>
                    <td className="small">{r.topic ?? <span className="muted">–</span>}</td>
                    <td>{r.status ? <span className={`chip ${LABEL[r.status].tone}`}>{LABEL[r.status].text}</span> : <span className="small muted">Not marked</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
