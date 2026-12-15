import { FoldCard } from "../../../fold-card";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getBatch } from "@/lib/plans";
import { classroomEnv } from "@/lib/env";
import { coursesForBatch } from "@/lib/classroom/sync";
import { ActionForm } from "../../../action-form";
import { chooseCourse, syncNow, disconnect, addFromClassroom, addClassroomTeacher } from "./actions";
import { SelectAll } from "./select-all";

export const metadata: Metadata = { title: "Google Classroom" };
export const instant = false;

const ERRORS: Record<string, string> = {
  notready: "The Classroom connection isn't set up on this site yet (Google keys missing).",
  denied: "You can't manage this batch's Classroom.",
  cancelled: "Google access wasn't given, so nothing was connected.",
  google: "Google didn't confirm the sign-in. Try again.",
  scopes: "Google didn't give all the read-only Classroom permissions. Connect again, and on Google's screen tick \"Select all\" (or every box) before Continue.",
  norefresh: "Google didn't give lasting access. Connect again.",
  save: "The connection couldn't be saved. Try again.",
};

const TEACHER_STATUS: Record<string, string> = {
  on_batch: "✓ Teaches this batch",
  available: "Teacher, not on this batch yet",
  tqc_unlinked: "TQC teacher, not linked to this partner yet",
  other_partner: "Teacher of another partner",
  other_role: "Uses QuestConnect in another role",
  inactive: "Switched off",
  new: "Not in QuestConnect yet",
};

function when(iso: string | null) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
}

type Link_ = { google_email: string; course_id: string | null; course_name: string | null; last_synced_at: string | null; last_status: string | null; last_message: string | null };

export default async function ClassroomPage({ params, searchParams }: PageProps<"/batch/[id]/classroom">) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner");
  const { id } = await params;
  const sp = await searchParams;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const supabase = await createClient();
  const [{ data: canManage }, { data: link }, { data: unmatched }, { data: cTeachers }] = await Promise.all([
    supabase.rpc("can_manage_classroom", { p_batch: id }),
    supabase.from("classroom_sync").select("google_email, course_id, course_name, last_synced_at, last_status, last_message").eq("batch_id", id).maybeSingle(),
    supabase.from("classroom_unmatched").select("email, name").eq("batch_id", id).order("email"),
    supabase.rpc("classroom_teacher_status", { p_batch: id }),
  ]);
  const teachers = (cTeachers ?? []) as { email: string; name: string | null; profile_id: string | null; full_name: string | null; status: string }[];
  if (!canManage) notFound();
  const env = classroomEnv();
  const l = link as Link_ | null;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] ?? "Something went wrong. Try again." : null;
  const PERM: Record<string, string> = {
    "classroom.courses.readonly": "see your classes",
    "classroom.rosters.readonly": "see class members",
    "classroom.course-work.readonly": "see assignments (classroom.course-work.readonly)",
    "classroom.student-submissions.students.readonly": "see students' work and grades (classroom.student-submissions.students.readonly)",
    "classroom.profile.emails": "see class members' email addresses",
  };
  const granted = typeof sp.granted === "string" && sp.granted ? sp.granted.split(",").filter((g) => /^classroom\.[a-z.]+$/.test(g)) : [];
  const missing = typeof sp.missing === "string" ? sp.missing.split(",").map((m) => PERM[m]).filter(Boolean) : [];

  let classes: { id: string; name: string }[] = [];
  let classesError = false;
  if (env.ready && l && !l.course_id) {
    try { classes = await coursesForBatch(id); } catch { classesError = true; }
  }

  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        <p className="small muted" style={{ margin: 0 }}><Link href={`/batch/${id}`}>← {batch.name}</Link></p>
        <h1 style={{ margin: 0 }}>Google Classroom</h1>
        <p className="muted" style={{ margin: 0 }}>
          QuestConnect copies this batch&apos;s class list, assignments, due dates, hand-ins and marks from Classroom. It only reads; nothing is changed in Classroom.
        </p>
      </div>

      <details className="card" open={!sp.connected}>
        <summary><strong>How to sync, in 5 steps</strong></summary>
        <ol className="small" style={{ margin: "8px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>
          <li><strong>Who can do it:</strong> the batch&apos;s teacher, a partner admin, ops or a founder, using a Google account that is a <strong>teacher or co-teacher</strong> of the class in Google Classroom. A student&apos;s account won&apos;t work.</li>
          <li>Click <strong>Connect Google Classroom</strong>, sign in with that account and tick <strong>every</strong> permission Google shows (all are read-only).</li>
          <li>Back here, choose the class that belongs to this batch and click <strong>Link class and sync</strong>.</li>
          <li>If students are listed under <strong>Needs linking</strong>, tick <strong>Select all</strong> (or the right ones) and click <strong>Add ticked students to this batch</strong>. It adds them and syncs again, so their hand-ins and marks come through.</li>
          <li>After that it syncs <strong>by itself every day</strong>. Use Sync now whenever you want fresh marks sooner.</li>
        </ol>
        <p className="small muted" style={{ margin: "8px 0 0" }}>
          Problems? &quot;Access blocked&quot; from Google means the account must be added as a test user in Google Cloud: ask a founder. Missing students usually use a different email in Classroom: add that email to the student, or link them from Needs linking.
        </p>
      </details>

      {error && <p className="notice error" role="alert">{error}{missing.length > 0 && <> Missing: {missing.join("; ")}.</>}{error && sp.error === "scopes" && <> Google gave: {granted.length ? granted.join(", ") : "no Classroom permissions"}.</>}</p>}
      {sp.connected === "1" && !error && <p className="notice success" role="status">Google account connected.</p>}

      {!env.ready ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Not set up yet</h2>
          <p style={{ margin: 0 }}>
            The Classroom connection needs the Google Classroom API switched on and its keys added to this site. Until then, the Assignments page shows sample data.
          </p>
        </section>
      ) : !l ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Connect</h2>
          <p className="small" style={{ margin: 0 }}>Follow the steps above. Use the Google account that teaches the class.</p>
          <form action="/api/classroom/start" method="post">
            <input type="hidden" name="batch" value={id} />
            <button className="btn primary" type="submit">Connect Google Classroom</button>
          </form>
        </section>
      ) : (
        <>
          <section className="card stack">
            <h2 style={{ margin: 0 }}>Connection</h2>
            <dl className="facts">
              <div><dt>Google account</dt><dd>{l.google_email}</dd></div>
              <div><dt>Class</dt><dd>{l.course_name ?? (l.course_id ? `Class ${l.course_id}` : "Not chosen yet")}</dd></div>
              <div><dt>Last sync</dt><dd>{when(l.last_synced_at)}{l.last_status === "error" && <span className="chip warn" style={{ marginLeft: 8 }}>Failed</span>}</dd></div>
            </dl>
            {l.last_message && <p className={`notice ${l.last_status === "error" ? "error" : "info"}`} style={{ margin: 0 }}>{l.last_message}</p>}

            {!l.course_id ? (
              classesError ? (
                <p className="notice error" style={{ margin: 0 }}>Couldn&apos;t read your classes from Google. Disconnect and connect again.</p>
              ) : classes.length === 0 ? (
                <p className="notice info" style={{ margin: 0 }}>This Google account doesn&apos;t teach any active class. Ask the class&apos;s teacher to add it as a co-teacher, then reload.</p>
              ) : (
                <ActionForm action={chooseCourse} hidden={{ batch: id }} label="Link class and sync" variant="primary" pendingLabel="Syncing…">
                  <label>Which class is this batch?
                    <select name="course" required defaultValue="">
                      <option value="" disabled>Choose a class</option>
                      {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                </ActionForm>
              )
            ) : (
              <div className="form-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <ActionForm action={syncNow} hidden={{ batch: id }} label="Sync now" variant="primary" pendingLabel="Syncing…" />
                <Link className="btn secondary" href={`/batch/${id}/assignments`}>See assignments</Link>
              </div>
            )}
            <ActionForm action={disconnect} hidden={{ batch: id }} label="Disconnect Classroom"
              confirm="Stop syncing this batch from Classroom? Assignments and marks already copied stay." />
          </section>

          <FoldCard id="classroom-meet" title="Online attendance from Google Meet">
            <p className="small" style={{ margin: 0 }}>
              After an online class, QuestConnect can read who joined the batch&apos;s Meet call and for how long, and fill in the register for the teacher to check and save.
            </p>
            <ol className="small" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>
              <li>Put the class&apos;s Meet link in the batch (batch page → <strong>Edit batch details</strong> → Online class link).</li>
              <li>Click <strong>Allow Meet attendance</strong> below and sign in with the account that <strong>runs or joins the Meet call</strong> (Google only shares calls that account was in). Tick every box Google shows.</li>
              <li>After each online class: batch → <strong>Attendance</strong> → <strong>Google Meet attendance</strong>, pick the date, check the suggestions and save.</li>
            </ol>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <form action="/api/classroom/start" method="post">
                <input type="hidden" name="batch" value={id} />
                <button className="btn secondary" type="submit">Allow Meet attendance</button>
              </form>
              <Link className="btn secondary" href={`/batch/${id}/attendance/meet`}>Google Meet attendance</Link>
            </div>
            <p className="small muted" style={{ margin: 0 }}>Signing in again keeps this batch&apos;s class and everything already synced.</p>
          </FoldCard>

          {teachers.length > 0 && (
            <FoldCard id="classroom-teachers" title="Teachers in Classroom" count={teachers.length}
              defaultOpen={teachers.some((t) => ["new", "available", "tqc_unlinked"].includes(t.status))}>
              <p className="small muted" style={{ margin: 0 }}>
                The class&apos;s teachers and co-teachers in Google Classroom, read at each sync. Ops, founders and partner admins can add the ones who teach this batch: someone new joins QuestConnect as a teacher of this batch&apos;s partner and signs in with the same email.
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Name in Classroom</th><th>Email</th><th>In QuestConnect</th><th><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>
                    {teachers.map((t) => (
                      <tr key={t.email}>
                        <td>{t.name ?? "–"}</td>
                        <td className="small">{t.email}</td>
                        <td className="small">{TEACHER_STATUS[t.status] ?? t.status}</td>
                        <td>
                          {me.role !== "teacher" && ["new", "available", "tqc_unlinked"].includes(t.status) && (
                            <ActionForm action={addClassroomTeacher} hidden={{ batch: id, email: t.email }}
                              label={t.status === "new" ? "Add as teacher" : "Add to this batch"} variant="secondary" pendingLabel="Adding…" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FoldCard>
          )}

          {(unmatched ?? []).length > 0 && (
            <section className="card stack">
              <h2 style={{ margin: 0 }}>Needs linking ({unmatched!.length})</h2>
              <p className="small muted" style={{ margin: 0 }}>
                These Classroom students don&apos;t match any student in this batch by email, so their work isn&apos;t shown. Tick the ones who belong to this batch and add them: they join with their Classroom name and email, and the sync runs again. If someone is already in the batch under another email, add this email as their second sign-in email on their details page instead.
              </p>
              <ActionForm action={addFromClassroom} hidden={{ batch: id }} label="Add ticked students to this batch" variant="primary" pendingLabel="Adding and syncing…">
                <SelectAll count={unmatched!.filter((u) => u.email.includes("@") && !u.email.startsWith("(")).length} />
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th style={{ width: 40 }}><span className="sr-only">Add</span></th><th>Name in Classroom</th><th>Email in Classroom</th></tr></thead>
                    <tbody>
                      {unmatched!.map((u) => {
                        const ok = u.email.includes("@") && !u.email.startsWith("(");
                        return (
                          <tr key={u.email}>
                            <td><input type="checkbox" name="email" value={u.email} disabled={!ok} aria-label={`Add ${u.name ?? u.email}`} /></td>
                            <td>{u.name ?? "–"}</td>
                            <td className="small">{ok ? u.email : "No email shared by Classroom"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </ActionForm>
            </section>
          )}
        </>
      )}
    </>
  );
}
