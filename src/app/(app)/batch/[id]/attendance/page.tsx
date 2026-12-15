import { PagedTable } from "../../../paged";
import { FoldCard } from "../../../fold-card";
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
import { pickMonth, firstDay, lastDay, classDaysOf, canEditDay, monthLabel, monthsBetween, monthlyAttendance, shiftMonth } from "@/lib/month";
import { AttendanceChart } from "./attendance-chart";
import { MonthGrid, MonthNav, MarkLegend, type Mark } from "./month-grid";
import { checkMeet } from "@/lib/meet";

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
  const isStaff = me.role === "ops" || me.role === "super_admin";
  const viewer = me.role === "partner" && (await myPartnerLevel(me.profileId)) !== "admin";
  const tabs = (active: "register" | "month" | "summary" | "analytics") => (
    <nav className="view-tabs" aria-label="Attendance views">
      <Link href={`/batch/${batch.id}/attendance`} aria-current={active === "register" ? "page" : undefined}>{viewer ? "Register" : "Take attendance"}</Link>
      <Link href={`/batch/${batch.id}/attendance?view=month`} aria-current={active === "month" ? "page" : undefined}>Month view</Link>
      <Link href={`/batch/${batch.id}/attendance?view=summary`} aria-current={active === "summary" ? "page" : undefined}>Last 4 weeks</Link>
      <Link href={`/batch/${batch.id}/attendance?view=analytics`} aria-current={active === "analytics" ? "page" : undefined}>Analytics</Link>
    </nav>
  );
  const header = (
    <div>
      <p className="small muted"><Link href={`/batch/${batch.id}`}>← Back to the batch</Link></p>
      <h1>Attendance</h1>
      <p className="muted">{batch.name}. Late counts as attended and excused classes are left out.</p>
    </div>
  );

  if (sp.view === "analytics") {
    // Default: the last 12 months up to this month. Any range of whole months can be picked.
    const now = today.slice(0, 7);
    const valid = (v: unknown) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null;
    let to = valid(sp.to) ?? now;
    let from = valid(sp.from) ?? shiftMonth(to, -11);
    if (from > to) [from, to] = [to, from];
    if (monthsBetween(from, to).length > 60) from = shiftMonth(to, -59);
    const months = monthsBetween(from, to);
    const rows = await supabase.from("attendance_session").select("held_on, attendance_mark(student_id, status)")
      .eq("batch_id", batch.id).gte("held_on", firstDay(from)).lte("held_on", lastDay(to));
    const stats = monthlyAttendance((rows.data ?? []).map((r) => ({
      held_on: r.held_on as string,
      marks: (r.attendance_mark ?? []) as { student_id: string; status: Mark }[],
    })), months);
    const totalMarked = stats.reduce((a, m) => a + m.marked, 0);
    const overall = totalMarked ? Math.round((100 * stats.reduce((a, m) => a + m.attended, 0)) / totalMarked) : null;
    const choices = monthsBetween(shiftMonth(now, -59), now).reverse();
    return (
      <>
        {header}
        {tabs("analytics")}
        <form className="card small filter-row" method="get">
          <input type="hidden" name="view" value="analytics" />
          <label>From <select name="from" defaultValue={from}>{choices.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
          <label>To <select name="to" defaultValue={to}>{choices.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
          <button className="btn secondary" type="submit">Show</button>
        </form>
        <section className="card stack">
          <div className="list-head">
            <h2 style={{ margin: 0 }}>Attendance by month</h2>
            <span className="small muted">{monthLabel(from)} to {monthLabel(to)} · overall {overall == null ? "–" : `${overall}%`}</span>
          </div>
          {stats.some((m) => m.classes > 0)
            ? <AttendanceChart stats={stats.map((m) => ({ ...m, label: monthLabel(m.month) }))} />
            : <p className="notice info" style={{ margin: 0 }}>No classes were marked between {monthLabel(from)} and {monthLabel(to)}.</p>}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Month</th><th>Classes held</th><th>Students</th><th>Attendance</th></tr></thead>
              <tbody>
                {stats.map((m) => (
                  <tr key={m.month}>
                    <td>{monthLabel(m.month)}</td>
                    <td>{m.classes}</td>
                    <td>{m.students}</td>
                    <td>{m.pct == null ? "–" : `${m.pct}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Students: everyone marked in at least one class that month. Late counts as attended; excused classes are left out.</p>
        </section>
      </>
    );
  }

  if (sp.view === "month") {
    const month = pickMonth(sp.month, today);
    const min = batch.startsOn.slice(0, 7);
    const max = (batch.endsOn < today ? batch.endsOn : today).slice(0, 7);
    const [students, monthSessions] = await Promise.all([
      visibleStudents({ batchId: batch.id }),
      supabase.from("attendance_session").select("held_on, attendance_mark(student_id, status)")
        .eq("batch_id", batch.id).gte("held_on", firstDay(month)).lte("held_on", lastDay(month)).order("held_on"),
    ]);
    const marks = new Map<string, Map<string, Mark>>();
    for (const ses of monthSessions.data ?? []) {
      marks.set(ses.held_on, new Map(((ses.attendance_mark ?? []) as { student_id: string; status: Mark }[]).map((m) => [m.student_id, m.status])));
    }
    const days = classDaysOf(month, { slots, breaks, taken: marks.keys(), startsOn: batch.startsOn, endsOn: batch.endsOn, today });
    return (
      <>
        {header}
        {tabs("month")}
        <section className="card stack">
          <div className="list-head">
            <h2 style={{ margin: 0 }}>{monthLabel(month)}</h2>
            <div className="list-head-actions">
              <a className="btn secondary small-btn" href={`/batch/${batch.id}/attendance/export?month=${month}`} download>Download this month (CSV)</a>
              <a className="btn secondary small-btn" href={`/batch/${batch.id}/attendance/export`} download>Download all (CSV)</a>
            </div>
          </div>
          <MonthNav month={month} base={`/batch/${batch.id}/attendance`} min={min} max={max < min ? min : max} extra={{ view: "month" }} />
          <MarkLegend />
          <MonthGrid batchId={batch.id} days={days} students={students.map((st) => ({ id: st.studentId, name: st.name }))} marks={marks} />
          <p className="small muted" style={{ margin: 0 }}>
            {viewer ? "Open a day to see its register."
              : isStaff ? "Open a day to see or change its register."
              : "Open a day to see its register. You can change registers from the last 7 days; for older ones, ask TQC."}
          </p>
        </section>
      </>
    );
  }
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
  const editable = !viewer && canEditDay(date, today, isStaff);
  // "Fill the register with these" from the Google Meet check: suggested marks for a day with none saved yet.
  let fromMeet: string | null = null;
  const meetMin = Number(sp.meet);
  if (editable && meetMin > 0 && Object.keys(initial).length === 0) {
    const online = await supabase.from("batch").select("online_url").eq("id", batch.id).maybeSingle();
    const r = await checkMeet({ batchId: batch.id, onlineUrl: online.data?.online_url ?? null, date, minMinutes: Math.min(240, meetMin), askerId: me.profileId });
    if (r.ok) {
      for (const m of r.marks) initial[m.profileId] = m.status;
      fromMeet = `Filled from Google Meet (present if in the call ${Math.min(240, meetMin)}+ minutes). Check it, change anyone who needs it, then save.`;
    }
  }
  const hasOnline = await supabase.from("batch").select("online_url").eq("id", batch.id).maybeSingle();
  const summary = sp.view === "summary";
  const low = students.filter((s) => { const p = stats.get(s.studentId)?.percent; return p != null && p < threshold; });

  return (
    <>
      {header}
      {tabs(summary ? "summary" : "register")}

      {!summary && (
      <FoldCard id="att-register-for" title={<>Register for {formatDate(date)}</>} defaultOpen>
        <form className="small" style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          <label>Class date <input type="date" name="date" defaultValue={date} max={today} /></label>
          <button className="btn secondary" type="submit">Open</button>
          {thisDay && <span className="chip ok">Already taken. Saving again updates it.</span>}
          {editable && hasOnline.data?.online_url && (
            <Link className="btn secondary" href={`/batch/${batch.id}/attendance/meet?date=${date}`}>Check Google Meet</Link>
          )}
        </form>
        {fromMeet && <p className="notice info small" role="status" style={{ margin: 0 }}>{fromMeet}</p>}
        {slots.length > 0 && <p className="small muted" style={{ margin: 0 }}>Class days: {describeSlots(slots)}</p>}
        {inBreak && (
          <p className="notice error small" role="alert" style={{ margin: 0 }}>
            {formatDate(date)} is inside the break &ldquo;{inBreak.label}&rdquo; ({formatDate(inBreak.starts_on)} to {formatDate(inBreak.ends_on)}). Check the date before saving.
          </p>
        )}
        {date < batch.startsOn && (
          <p className="notice error small" role="alert" style={{ margin: 0 }}>This date is before the batch starts ({formatDate(batch.startsOn)}).</p>
        )}
        {!viewer && !editable && (
          <p className="notice info small" style={{ margin: 0 }}>
            This class was more than 7 days ago, so the register is read-only for you. Ask TQC (ops) if it needs a change.
          </p>
        )}
        <Register key={`${date}${fromMeet ? "-meet" : ""}`} batchId={batch.id} date={date} topic={thisDay?.topic ?? ""} online={thisDay?.online ?? Boolean(fromMeet)}
          readOnly={!editable} readOnlyNote={viewer ? undefined : "Read-only: this class was more than 7 days ago."}
          students={students.map((s) => ({ id: s.studentId, name: s.name }))} initial={initial} />
      </FoldCard>
      )}

      {summary && (<>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Below {threshold}% ({low.length})</h2>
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
          <a className="btn secondary small-btn" href={`/batch/${batch.id}/attendance/export`} download>Download all (CSV)</a>
        </div>
        <PagedTable size={20} head={<thead><tr><th>Student</th><th>Attended</th><th>%</th></tr></thead>} rows={students.map((s) => {
                const st = stats.get(s.studentId);
                const risk = st?.percent != null && st.percent < threshold;
                return (
                  <tr key={s.studentId}>
                    <td>{s.name}</td>
                    <td className="small">{st ? `${st.attended} of ${st.sessions}` : "–"}</td>
                    <td>{st?.percent != null ? <span className={`chip ${risk ? "risk" : "ok"}`}>{st.percent}%</span> : <span className="muted">–</span>}</td>
                  </tr>
                );
              })} />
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
      </>)}
    </>
  );
}
