import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, nowMs } from "@/lib/data";
import { batchReport } from "@/lib/report";
import { myAssignments, placementInterviews, submissionLabel } from "@/lib/tracking";
import { InterviewLog } from "../../interview-log";
import { ReadyToggle } from "../../ready-toggle";

export const metadata: Metadata = { title: "Student · Placement" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * Everything the placement team needs about one student: attendance,
 * assignments, interview scores, job interviews, and who marked them ready.
 */
export default async function PlacementStudent({ params }: PageProps<"/placement/student/[id]">) {
  const me = await requireRole("placement", "ops", "super_admin", "teacher");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: profile } = await supabase.from("profile").select("id, full_name, email").eq("id", id).eq("role", "student").maybeSingle();
  if (!profile) notFound();
  const { data: enrolment } = await supabase.from("enrolment")
    .select("id, status, placement_ready, ready_at, ready_reason, ended_on, batch:batch_id(id, name, partner:partner_id(name)), ready_by:ready_by(full_name)")
    .eq("student_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const batch = one(enrolment?.batch ?? null) as { id: string; name: string; partner: { name: string } | { name: string }[] | null } | null;
  const partnerName = batch ? one(batch.partner)?.name ?? "" : "";
  const readyBy = one(enrolment?.ready_by ?? null) as { full_name: string } | null;
  const now = await nowMs();

  const [report, assignments, jobs, interviews, phone, att] = await Promise.all([
    batch ? batchReport({ id: batch.id, partnerName }, now, { includeCompleted: true }) : Promise.resolve(null),
    batch ? myAssignments(batch.id, id) : Promise.resolve([]),
    placementInterviews({ studentId: id }),
    supabase.from("interview_session").select("id, kind, attempt_no, percent, band, created_at, verified")
      .eq("student_id", id).eq("state", "scored").order("created_at", { ascending: false }).limit(20),
    supabase.rpc("student_contact", { p_student: id }),
    batch ? supabase.from("attendance_session").select("held_on, topic, attendance_mark(student_id, status)")
      .eq("batch_id", batch.id).eq("attendance_mark.student_id", id).order("held_on", { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
  ]);
  const line = report?.lines.find((l) => l.student.studentId === id) ?? null;
  const founder = me.role === "super_admin";

  return (
    <>
      <p className="small"><a href="/placement">← Placement</a></p>
      <h1>{profile.full_name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {batch ? <>{partnerName} › <a href={`/batch/${batch.id}`}>{batch.name}</a></> : "No batch"}
        {enrolment?.status && enrolment.status !== "active" && <> · <span className="chip">{enrolment.status}</span></>}
        {" · "}<a href={`mailto:${profile.email}`}>{profile.email}</a>
        {typeof phone.data === "string" && phone.data && <> · <a href={`tel:${phone.data}`}>{phone.data.replace("+91", "")}</a></>}
        {me.role !== "placement" && <> · <a href={`/students/${id}/details`}>Details</a></>}
      </p>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>Placement readiness</h2>
        {enrolment?.placement_ready
          ? <p style={{ margin: 0 }}><span className="chip ok">Ready for placement</span> Marked by {readyBy?.full_name ?? "a teacher"}{enrolment.ready_at && ` on ${formatDate(enrolment.ready_at.slice(0, 10))}`}.{enrolment.ready_reason && ` “${enrolment.ready_reason}”`}</p>
          : <p style={{ margin: 0 }}>Not marked ready yet.{line?.suggested && <> <span className="chip warn">Suggested</span> They meet the thresholds in Settings.</>}</p>}
        {founder && enrolment && <ReadyToggle enrolmentId={enrolment.id} ready={enrolment.placement_ready} name={profile.full_name} suggested={line?.suggested} />}
      </section>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Attendance</h2>
          <p style={{ margin: 0, fontSize: "1.6rem" }}>{line?.attendance?.percent != null ? `${line.attendance.percent}%` : "–"}</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {(att.data ?? []).slice(0, 10).map((s) => {
              const m = (s.attendance_mark as { status: string }[] | null)?.[0];
              return <li key={s.held_on}>{formatDate(s.held_on)}{s.topic && ` · ${s.topic}`}: {m?.status ?? "not marked"}</li>;
            })}
          </ul>
        </section>
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Interview scores</h2>
          {(interviews.data ?? []).length === 0 ? <p className="muted" style={{ margin: 0 }}>No scored interviews yet.</p> : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {(interviews.data ?? []).map((s) => (
                <li key={s.id}>
                  {s.kind === "english" ? <a href={`/interview/${s.id}`}>English attempt {s.attempt_no}</a> : `Technical attempt ${s.attempt_no}`}: {s.percent}%{s.band && ` · ${s.band}`}
                  {!s.verified && <span className="small muted"> (unverified)</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>Assignments</h2>
        {assignments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No assignments yet.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Assignment</th><th>Due</th><th>Status</th><th>Score</th></tr></thead>
            <tbody>{assignments.map((a) => {
              const l = submissionLabel(a.sub, a.dueAt, now);
              return (
                <tr key={a.id}>
                  <td>{a.title}</td>
                  <td className="small">{a.dueAt ? formatDate(a.dueAt.slice(0, 10)) : "–"}</td>
                  <td><span className={`chip ${l.tone}`}>{l.text}</span></td>
                  <td className="small">{a.sub?.grade != null && a.maxPoints ? `${a.sub.grade}/${a.maxPoints}` : "–"}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>Job interviews</h2>
        <InterviewLog rows={jobs} canEdit={me.role !== "teacher"} canConfirm={me.role !== "teacher"} fixedStudent={id} />
      </section>
    </>
  );
}
