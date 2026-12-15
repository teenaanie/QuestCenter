import Link from "next/link";
import type { Metadata } from "next";
import { requireStudentView, studentBatches } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { getSetting, formatDate, nowMs } from "@/lib/data";
import { attendanceByStudent, attendanceThreshold, myAssignments, submissionLabel, placementInterviews, STAGES, type Stage } from "@/lib/tracking";
import { getBatch, planForStudent } from "@/lib/plans";
import { batchDetail } from "@/lib/batch";
import { ClassroomButton } from "../batch/[id]/batch-parts";
import { NoBatch } from "./no-batch";
import { StatTiles } from "../stat-tiles";

// Furthest a job interview got, from least to most advanced.
const STAGE_ORDER: Stage[] = ["not_selected", "offer_withdrawn", "declined", "applied", "interviewed", "next_round", "offer", "left_job", "placed"];

export const metadata: Metadata = { title: "My journey" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function StudentHome() {
  const me = await requireStudentView();
  const supabase = await createClient();

  const [batches, technicalUrl, allowance, latestEnglish, jobs, enrolment] = await Promise.all([
    studentBatches(me),
    getSetting<string>("interview.technical_url", ""),
    supabase.rpc("interview_allowance", { p_student: me.profileId, p_kind: "english" }),
    supabase.from("interview_session").select("id, percent, band, ended_at").eq("student_id", me.profileId)
      .eq("kind", "english").eq("state", "scored").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    placementInterviews({ studentId: me.profileId }),
    supabase.from("enrolment").select("id, status, placement_ready, ended_on, ended_reason, batch_id").eq("student_id", me.profileId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const english = (allowance.data as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 };
  const batch = batches[0];
  const firstName = me.name.split(" ")[0];
  const [full, detail] = batch ? await Promise.all([getBatch(batch.id), batchDetail(batch.id)]) : [null, null];
  const furthest = jobs.reduce<Stage | null>((best, j) => (best == null || STAGE_ORDER.indexOf(j.stage) > STAGE_ORDER.indexOf(best) ? j.stage : best), null);
  const plan = full ? await planForStudent(full, me.profileId) : null;
  const [attendance, threshold, assignments, now] = full
    ? await Promise.all([attendanceByStudent(full.id), attendanceThreshold(), myAssignments(full.id, me.profileId), nowMs()])
    : [new Map(), 75, [], 0] as const;
  const att = attendance.get(me.profileId);
  const upcoming = assignments.filter((a) => a.dueAt && Date.parse(a.dueAt) >= now && a.sub?.state !== "turned_in" && a.sub?.state !== "returned").slice(0, 3);
  const missing = assignments.filter((a) => submissionLabel(a.sub, a.dueAt, now).tone === "risk");
  const current = plan?.units.find((u) => u.state === "current" || u.state === "in_progress" || u.state === "overdue")
    ?? plan?.units.find((u) => u.state === "upcoming");

  const place = enrolment.data;
  if (!batch || !place || place.status === "pending" || place.status === "dropped") {
    return <NoBatch firstName={firstName} pending={place?.status === "pending"} ended={place?.status === "dropped" ? place.ended_on : null} />;
  }
  const completed = place.status === "completed";

  // My history: every place the student has had, and their reports so far.
  const [{ data: places }, { count: reports }] = await Promise.all([
    supabase.from("enrolment").select("id, status, created_at, ended_on, batch:batch_id(name, starts_on, ends_on)")
      .eq("student_id", me.profileId).order("created_at", { ascending: false }).limit(20),
    supabase.from("interview_session").select("id", { count: "exact", head: true }).eq("student_id", me.profileId).eq("state", "scored"),
  ]);
  const history = (places ?? []).map((p) => {
    const b = (Array.isArray(p.batch) ? p.batch[0] : p.batch) as { name: string; starts_on: string; ends_on: string } | null;
    return { id: p.id, status: p.status as string, name: b?.name ?? "", from: b?.starts_on ?? p.created_at, to: p.ended_on ?? b?.ends_on ?? null };
  });

  // The single most useful thing to do next.
  const next: { title: string; body: string; href: string; cta: string; external?: boolean } =
    completed ? { title: "Your certificate is ready", body: "Congratulations on completing the course. Keep logging job interviews here so TQC can help.", href: "/student/certificate", cta: "My certificates" }
    : missing.length ? { title: `Hand in ${missing[0].title.split(":")[0]}`, body: missing.length > 1 ? `${missing.length} assignments are missing. Hand them in as soon as you can.` : "This assignment is past its due date. Hand it in as soon as you can.", href: detail?.classroomUrl ?? "/student/batch", cta: detail?.classroomUrl ? "Open Google Classroom" : "Open my batch", external: !!detail?.classroomUrl }
    : att?.percent != null && att.percent < threshold ? { title: "Come to every class this week", body: `Your attendance is ${att.percent}% over the last 4 weeks. If something is stopping you, tell us.`, href: "/student/talk", cta: "Talk to Us" }
    : current && plan ? { title: `This ${plan.cadence === "weekly" ? "week" : "month"}: ${current.title}`, body: `${plan.doneCount} of ${plan.units.length} done · ${plan.pace.label}. Mark it done when you finish.`, href: "/student/plan", cta: "Open my plan" }
    : english.used < english.allowed && !latestEnglish.data ? { title: "Try a practice English interview", body: "About 15 minutes with an AI partner. You get a report on what went well and what to say differently.", href: "/student/interview", cta: "Start practising" }
    : { title: "Ask the tutor", body: "Questions about your course, answered from TQC's own classes and slides.", href: "/student/tutor", cta: "Ask a question" };

  const STATUS_LABEL: Record<string, string> = { active: "Learning now", completed: "Completed", transferred: "Moved", dropped: "Left", pending: "Waiting for approval" };

  return (
    <>
      <section className="stack" style={{ gap: 6 }}>
        <h1 style={{ margin: 0 }}>Welcome, {firstName}</h1>
        <p className="muted" style={{ margin: 0 }}>
          {batch.programmeTitle} · {batch.name} · {formatDate(batch.startsOn)} to {formatDate(batch.endsOn)}
        </p>
      </section>

      <section className="card accent stack next-step" aria-labelledby="next-step">
        <p className="small muted" style={{ margin: 0 }}>Your next step</p>
        <h2 id="next-step" style={{ margin: 0 }}>{next.title}</h2>
        <p style={{ margin: 0 }}>{next.body}</p>
        <p style={{ margin: 0 }}>
          {next.external
            ? <a className="btn primary" href={next.href} target="_blank" rel="noopener noreferrer">{next.cta} ↗</a>
            : <Link className="btn primary" href={next.href}>{next.cta}</Link>}
        </p>
      </section>

      <StatTiles tiles={[
        { label: "my attendance", value: att?.percent == null ? "–" : `${att.percent}%`, hint: "last 4 weeks", href: "/student/attendance",
          tone: att?.percent != null && att.percent < threshold ? "risk" : att?.percent != null ? "ok" : undefined },
        { label: "plan done", value: plan ? `${plan.doneCount} of ${plan.units.length}` : "–", hint: plan?.pace.label, href: "/student/plan" },
        { label: "assignments to hand in", value: missing.length, hint: upcoming.length ? `${upcoming.length} due soon` : undefined, href: "#history", tone: missing.length ? "risk" : undefined },
        { label: "English interview", value: latestEnglish.data?.percent != null ? `${latestEnglish.data.percent}%` : "–",
          hint: `${english.used} of ${english.allowed} attempts used`, href: "/student/interview" },
        { label: "job interviews", value: jobs.length, hint: furthest ? `furthest: ${STAGES[furthest]}` : undefined, href: "/student/interview" },
        { label: "placement", value: place.placement_ready ? "Ready" : "Not yet", href: "/student/interview", tone: place.placement_ready ? "ok" : undefined },
      ]} />

      <nav className="shortcuts" aria-label="Shortcuts">
        {detail?.classroomUrl && <ClassroomButton url={detail.classroomUrl} />}
        <Link className="btn secondary" href="/student/batch">Batch and content</Link>
        <Link className="btn secondary" href="/student/tutor">Ask the tutor</Link>
        <Link className="btn secondary" href="/student/interview">Practise an interview</Link>
        {technicalUrl && <a className="btn secondary" href={technicalUrl} target="_blank" rel="noopener noreferrer">Technical interview ↗</a>}
        <Link className="btn secondary" href="/student/talk">Talk to Us</Link>
      </nav>

      <section className="card stack" aria-labelledby="history">
        <h2 id="history" style={{ margin: 0 }}>My history</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Batch</th><th>Status</th><th>Dates</th><th></th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>{h.name}</td>
                  <td><span className={`chip${h.status === "completed" || h.status === "active" ? " ok" : ""}`}>{STATUS_LABEL[h.status] ?? h.status}</span></td>
                  <td className="small">{formatDate(h.from)}{h.to ? ` to ${formatDate(h.to)}` : ""}</td>
                  <td className="actions">{h.status === "completed" && <Link className="btn secondary small-btn" href={`/student/certificate/${h.id}`}>Certificate</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small" style={{ margin: 0 }}>
          <Link href="/student/interview">{reports ?? 0} interview report{reports === 1 ? "" : "s"}</Link> ·{" "}
          <Link href="/student/interview">{jobs.length} job interview{jobs.length === 1 ? "" : "s"} logged</Link>
        </p>
      </section>
    </>
  );
}
