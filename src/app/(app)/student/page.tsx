import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleBatches, getSetting, formatDate } from "@/lib/data";
import { getBatch, planForStudent } from "@/lib/plans";

export const metadata: Metadata = { title: "My journey" };

// Everything here depends on who is signed in, so there is no shared shell to
// prefetch; the page renders per request (loading.tsx covers the wait).
export const instant = false;

export default async function StudentHome() {
  const me = await requireRole("student");
  const supabase = await createClient();

  const [batches, teachers, technicalUrl, allowance] = await Promise.all([
    visibleBatches(),
    supabase.from("profile").select("full_name").eq("role", "teacher").limit(10),
    getSetting<string>("interview.technical_url", ""),
    supabase.rpc("interview_allowance", { p_student: me.profileId, p_kind: "english" }),
  ]);
  const english = (allowance.data as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 };
  const batch = batches[0];
  const firstName = me.name.split(" ")[0];
  const full = batch ? await getBatch(batch.id) : null;
  const plan = full ? await planForStudent(full, me.profileId) : null;
  const current = plan?.units.find((u) => u.state === "current" || u.state === "in_progress" || u.state === "overdue")
    ?? plan?.units.find((u) => u.state === "upcoming");

  if (!batch) {
    return (
      <div className="card stack">
        <h1>Welcome, {firstName}</h1>
        <p>You aren&apos;t in a batch yet. Your TQC coordinator will add you to one soon.</p>
      </div>
    );
  }

  return (
    <>
      <section className="stack">
        <h1>Welcome, {firstName}</h1>
        <p className="muted">
          {batch.programmeTitle} · {batch.name} · {formatDate(batch.startsOn)} to {formatDate(batch.endsOn)}
        </p>
        {teachers.data && teachers.data.length > 0 && (
          <p className="small muted">Your teacher{teachers.data.length > 1 ? "s" : ""}: {teachers.data.map((t) => t.full_name).join(", ")}</p>
        )}
      </section>

      <section className="grid cols-2">
        <div className="card accent stack">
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
          <h2>Talk to Us</h2>
          <p className="muted small">Stuck, worried about finishing or about placement? The TQC team is here to help.</p>
          <p style={{ margin: 0 }}><Link className="btn secondary" href="/student/talk">Talk to Us</Link></p>
        </div>
        <div className="card stack">
          <h2>Assignments</h2>
          <p className="muted small">Due dates and scores from Google Classroom will appear here.</p>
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
