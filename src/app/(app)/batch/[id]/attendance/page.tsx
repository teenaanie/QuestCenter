import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleStudents, formatDate, todayIST } from "@/lib/data";
import { getBatch, breaksFor } from "@/lib/plans";
import { latestClassDate, describeSlots, type ClassSlot } from "@/lib/schedule";
import { attendanceByStudent, attendanceThreshold } from "@/lib/tracking";
import { Register } from "./register";
import { myPartnerLevel } from "@/lib/access";

export const metadata: Metadata = { title: "Attendance" };
export const instant = false;

export default async function AttendancePage({ params, searchParams }: PageProps<"/batch/[id]/attendance">) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner");
  const { id } = await params;
  const sp = await searchParams;
  const batch = await getBatch(id);
  if (!batch) notFound();

  const today = await todayIST();
  const supabase = await createClient();
  const [slotRows, breaks] = await Promise.all([
    supabase.from("batch_class_slot").select("weekday, start_time, end_time").eq("batch_id", batch.id),
    breaksFor(batch),
  ]);
  const slots = (slotRows.data ?? []) as ClassSlot[];
  // With no date chosen: today if it is a class day, else the most recent class day.
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today
    ? sp.date : latestClassDate(slots, breaks, today, batch.startsOn);
  const inBreak = breaks.find((b) => !b.student_id && date >= b.starts_on && date <= b.ends_on);
  const [students, stats, threshold, sessions] = await Promise.all([
    visibleStudents({ batchId: batch.id }),
    attendanceByStudent(batch.id),
    attendanceThreshold(),
    supabase.from("attendance_session").select("id, held_on, topic, online, attendance_mark(student_id, status)")
      .eq("batch_id", batch.id).order("held_on", { ascending: false }).limit(60),
  ]);
  const thisDay = (sessions.data ?? []).find((s) => s.held_on === date);
  const initial = Object.fromEntries(((thisDay?.attendance_mark ?? []) as { student_id: string; status: string }[])
    .map((m) => [m.student_id, m.status])) as Record<string, "present" | "late" | "absent" | "excused">;
  const low = students.filter((s) => { const p = stats.get(s.studentId)?.percent; return p != null && p < threshold; });

  return (
    <>
      <div>
        <p className="small muted"><Link href={`/batch/${batch.id}`}>← Back to the batch</Link></p>
        <h1>Attendance</h1>
        <p className="muted">{batch.name}. Attendance is counted over the last 4 weeks; late counts as attended and excused classes are left out.</p>
      </div>

      <section className="card stack">
        <h2>Register for {formatDate(date)}</h2>
        <form className="small" style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          <label>Class date <input type="date" name="date" defaultValue={date} max={today} /></label>
          <button className="btn secondary" type="submit">Open</button>
          {thisDay && <span className="chip ok">Already taken. Saving again updates it.</span>}
        </form>
        {slots.length > 0 && <p className="small muted" style={{ margin: 0 }}>Class days: {describeSlots(slots)}</p>}
        {inBreak && (
          <p className="notice error small" role="alert" style={{ margin: 0 }}>
            {formatDate(date)} is inside the break &ldquo;{inBreak.label}&rdquo; ({formatDate(inBreak.starts_on)} to {formatDate(inBreak.ends_on)}). Check the date before saving.
          </p>
        )}
        {date < batch.startsOn && (
          <p className="notice error small" role="alert" style={{ margin: 0 }}>This date is before the batch starts ({formatDate(batch.startsOn)}).</p>
        )}
        <Register key={date} batchId={batch.id} date={date} topic={thisDay?.topic ?? ""} online={thisDay?.online ?? false}
          readOnly={me.role === "partner" && (await myPartnerLevel(me.profileId)) !== "admin"}
          students={students.map((s) => ({ id: s.studentId, name: s.name }))} initial={initial} />
      </section>

      <section className="card stack">
        <h2>Below {threshold}% ({low.length})</h2>
        {low.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody is below {threshold}%.</p> : (
          <p style={{ margin: 0 }} className="small">
            {low.map((s) => `${s.name} (${stats.get(s.studentId)?.percent}%)`).join(" · ")}
          </p>
        )}
        <p className="small muted" style={{ margin: 0 }}>Students below the line get a reminder once a week, and you get an alert.</p>
      </section>

      <section className="card stack">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <h2>Last 4 weeks</h2>
          <a className="btn secondary" href={`/batch/${batch.id}/attendance/export`} download>Download as CSV</a>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Student</th><th>Attended</th><th>%</th></tr></thead>
            <tbody>
              {students.map((s) => {
                const st = stats.get(s.studentId);
                const risk = st?.percent != null && st.percent < threshold;
                return (
                  <tr key={s.studentId}>
                    <td>{s.name}</td>
                    <td className="small">{st ? `${st.attended} of ${st.sessions}` : "–"}</td>
                    <td>{st?.percent != null ? <span className={`chip ${risk ? "risk" : "ok"}`}>{st.percent}%</span> : <span className="muted">–</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <details>
          <summary className="small">Past registers ({(sessions.data ?? []).length})</summary>
          <ul className="small" style={{ paddingLeft: 18 }}>
            {(sessions.data ?? []).map((s) => {
              const marks = (s.attendance_mark ?? []) as { status: string }[];
              const came = marks.filter((m) => m.status === "present" || m.status === "late").length;
              return (
                <li key={s.id}>
                  <Link href={`/batch/${batch.id}/attendance?date=${s.held_on}`}>{formatDate(s.held_on)}</Link>
                  {s.topic && ` · ${s.topic}`}{s.online && " · online"} · {came} of {marks.length} attended
                </li>
              );
            })}
          </ul>
        </details>
      </section>
    </>
  );
}
