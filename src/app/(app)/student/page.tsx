import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches, getSetting, formatDate, nowMs } from "@/lib/data";
import { attendanceByStudent, attendanceThreshold, myAssignments, submissionLabel, placementInterviews, STAGES, type Stage } from "@/lib/tracking";
import { getBatch, planForStudent } from "@/lib/plans";
import { batchDetail } from "@/lib/batch";
import { describeSlots } from "@/lib/schedule";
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
  const me = await requireRole("student");
  const supabase = await createClient();

  const [batches, technicalUrl, allowance, latestEnglish, jobs, enrolment] = await Promise.all([
    visibleBatches(),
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
  const scored = assignments.filter((a) => a.sub?.grade != null).slice(-3).reverse();
  const current = plan?.units.find((u) => u.state === "current" || u.state === "in_progress" || u.state === "overdue")
    ?? plan?.units.find((u) => u.state === "upcoming");

  const place = enrolment.data;
  if (!batch || !place || place.status === "pending" || place.status === "dropped") {
    return <NoBatch firstName={firstName} pending={place?.status === "pending"} ended={place?.status === "dropped" ? place.ended_on : null} />;
  }
  const completed = place.status === "completed";

  return (
    <>
      <section className="stack">
        <h1>Welcome, {firstName}</h1>
        <p className="muted">
          {batch.programmeTitle} · {batch.name} · {formatDate(batch.startsOn)} to {formatDate(batch.endsOn)}
        </p>
        {detail?.classroomUrl && <p style={{ margin: 0 }}><ClassroomButton url={detail.classroomUrl} /></p>}
      </section>

      <StatTiles tiles={[
        { label: "my attendance", value: att?.percent == null ? "–" : `${att.percent}%`, hint: "last 4 weeks", href: "/student/attendance",
          tone: att?.percent != null && att.percent < threshold ? "risk" : att?.percent != null ? "ok" : undefined },
        { label: "plan done", value: plan ? `${plan.doneCount} of ${plan.units.length}` : "–", hint: plan?.pace.label, href: "/student/plan" },
        { label: "assignments to hand in", value: missing.length, hint: upcoming.length ? `${upcoming.length} due soon` : undefined, tone: missing.length ? "risk" : undefined },
        { label: "English interview", value: latestEnglish.data?.percent != null ? `${latestEnglish.data.percent}%` : "–",
          hint: `${english.used} of ${english.allowed} attempts used`, href: "/student/interview" },
        { label: "job interviews", value: jobs.length, hint: furthest ? `furthest: ${STAGES[furthest]}` : undefined, href: "/student/interview" },
        { label: "placement", value: place.placement_ready ? "Ready" : "Not yet", tone: place.placement_ready ? "ok" : undefined },
      ]} />

      {completed && (
        <section className="card accent stack">
          <h2 style={{ margin: 0 }}>🎓 You completed the course</h2>
          <p style={{ margin: 0 }}>Congratulations{place.ended_on && ` (${formatDate(place.ended_on)})`}! Your certificate is ready, and you can keep logging job interviews here.</p>
          <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link className="btn primary" href="/student/certificate">My certificate</Link>
            <Link className="btn secondary" href="/student/talk">Tell us how the course went</Link>
          </p>
        </section>
      )}

      <section className="grid cols-2">
        <div className="card accent stack">
          <h2>My batch</h2>
          <p className="small" style={{ margin: 0 }}>{batch.name}</p>
          {detail && (
            <>
              <p className="small muted" style={{ margin: 0 }}>{detail.slots.length ? describeSlots(detail.slots) : "Class times not set yet"}</p>
              {detail.teachers.length > 0 && (
                <p className="small muted" style={{ margin: 0 }}>Teacher{detail.teachers.length > 1 ? "s" : ""}: {detail.teachers.map((t) => t.name).join(", ")}</p>
              )}
              {detail.announcements[0] && <p className="small" style={{ margin: 0 }}>Latest: <strong>{detail.announcements[0].title}</strong></p>}
            </>
          )}
          <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link className="btn secondary" href="/student/batch">Batch details and content</Link>
            <Link className="btn secondary" href="/student/attendance">My attendance</Link>
          </p>
        </div>
        <div className="card stack">
          <h2>My plan</h2>
          {current ? (
            <>
              <p className="small muted" style={{ margin: 0 }}>This {plan?.cadence === "weekly" ? "week" : "month"}</p>
              <p style={{ margin: 0 }}><strong>{current.title}</strong></p>
              <p className="small" style={{ margin: 0 }}>{plan?.doneCount} of {plan?.units.length} done · {plan?.pace.label}</p>
            </>
          ) : (
            <p className="muted small">Your teacher is preparing your {batch.cadence} plan.</p>
          )}
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/plan">Open my plan</Link></p>
        </div>
        <div className="card stack">
          <h2>Ask the tutor</h2>
          <p className="muted small">Questions about your course, answered from TQC&apos;s own classes and slides.</p>
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/tutor">Ask a question</Link></p>
        </div>
        <div className="card stack">
          <h2>Practice interviews</h2>
          <p className="small">English interview: {english.used} of {english.allowed} attempts used.</p>
          {latestEnglish.data && (
            <p className="small" style={{ margin: 0 }}>
              Latest score: <strong>{latestEnglish.data.percent ?? "–"}%</strong>{latestEnglish.data.band && ` · ${latestEnglish.data.band}`}{" "}
              <Link href={`/interview/${latestEnglish.data.id}`}>View report</Link>
            </p>
          )}
          <p className="small">
            Technical interview:{" "}
            {technicalUrl ? (
              <a href={technicalUrl} target="_blank" rel="noopener noreferrer">open the technical interview</a>
            ) : (
              "link not set yet"
            )}
          </p>
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/interview">Practise an interview</Link></p>
        </div>
        <div className="card stack">
          <h2>My placement</h2>
          <p style={{ margin: 0 }}>
            {enrolment.data?.placement_ready
              ? <span className="chip ok">Ready for placement</span>
              : <span className="chip">Not marked placement-ready yet</span>}
          </p>
          <p className="small" style={{ margin: 0 }}>
            {jobs.length
              ? <>{jobs.length} job interview{jobs.length === 1 ? "" : "s"} logged · furthest: <strong>{furthest ? STAGES[furthest] : "–"}</strong></>
              : "No job interviews logged yet. Add each one you attend, so TQC can help."}
          </p>
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/interview">My job interviews</Link></p>
        </div>
        <div className="card stack">
          <h2>Talk to Us</h2>
          <p className="muted small">Stuck, worried about finishing or about placement? The TQC team is here to help.</p>
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/talk">Talk to Us</Link></p>
        </div>
        <div className="card stack">
          <h2>Attendance</h2>
          {att?.percent != null ? (
            <>
              <p style={{ margin: 0 }}>
                <span className={`chip ${att.percent < threshold ? "risk" : "ok"}`} style={{ fontSize: "1.1rem" }}>{att.percent}%</span>
                <span className="small muted"> · {att.attended} of {att.sessions} classes in the last 4 weeks</span>
              </p>
              {att.percent < threshold && <p className="small" style={{ margin: 0 }}>Try to come to every class this week. If something is stopping you, use Talk to Us.</p>}
            </>
          ) : <p className="muted small" style={{ margin: 0 }}>No classes recorded yet.</p>}
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/attendance">See every class</Link></p>
        </div>
        <div className="card stack">
          <h2>Assignments</h2>
          {assignments.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No assignments yet.</p> : (
            <>
              {missing.length > 0 && <p className="notice error small" style={{ margin: 0 }}>{missing.length} missing: {missing.map((m) => m.title.split(":")[0]).join(", ")}. Hand {missing.length > 1 ? "them" : "it"} in as soon as you can.</p>}
              <p className="small" style={{ margin: 0 }}><strong>Coming up</strong></p>
              {upcoming.length ? (
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {upcoming.map((a) => <li key={a.id}>{a.title} · due {new Date(a.dueAt!).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</li>)}
                </ul>
              ) : <p className="small muted" style={{ margin: 0 }}>Nothing due right now.</p>}
              {scored.length > 0 && (
                <>
                  <p className="small" style={{ margin: 0 }}><strong>Latest scores</strong></p>
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                    {scored.map((a) => <li key={a.id}>{a.title.split(":")[0]}: {a.sub!.grade}/{a.maxPoints}</li>)}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </section>

      <section className="card stack">
        <h2>What you&apos;ll learn</h2>
        <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
          {batch.modules.map((m) => (
            <li key={m.title}>
              <strong>{m.title}</strong> <span className="muted small">· about {m.hours} hours</span>
              <div className="small muted">{m.topics.join(" · ")}</div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
