import { FormDialog, ListHead } from "../../../form-dialog";
import { ListSearch } from "../../../list-search";
import { Tabs } from "../../../tabs";
import { matches, searchText, pageOf, pageHref, clearHref, STUDENT_PAGE } from "@/lib/list-params";
import { ListFoot } from "../../../list-more";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole, HOME } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { visibleStudents } from "@/lib/data";
import { getBatch } from "@/lib/plans";
import { ActionForm } from "../../../action-form";
import { grantAttempt, recordTechnical } from "../../../interview/actions";
import { AddTechnicalResult } from "../../../technical-result";

export const metadata: Metadata = { title: "Interviews" };
export const instant = false;

type Session = { id: string; student_id: string; kind: string; state: string; percent: number | null; band: string | null; attempt_no: number };

export default async function BatchInterviewsPage({ params, searchParams }: PageProps<"/batch/[id]/interviews">) {
  const me = await requireRole("teacher", "ops", "super_admin", "placement");
  const { id } = await params;
  const sp = await searchParams;
  const q = searchText(sp);
  const { page, from } = pageOf(sp, STUDENT_PAGE);
  const batch = await getBatch(id);
  if (!batch) notFound();
  const students = await visibleStudents({ batchId: batch.id });
  // Search, then show one page at a time; only that page's students are looked up.
  const found = students.filter((s) => matches(q, s.name, s.email));
  const shown = found.slice(from, from + STUDENT_PAGE);
  const hasNext = found.length > from + STUDENT_PAGE;
  const path = `/batch/${batch.id}/interviews`;
  const ids = shown.map((s) => s.studentId);
  const supabase = await createClient();
  const [{ data: sessions }, allowances] = await Promise.all([
    ids.length
      ? supabase.from("interview_session").select("id, student_id, kind, state, percent, band, attempt_no")
          .in("student_id", ids).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as Session[] }),
    Promise.all(ids.map(async (sid) => {
      const { data } = await supabase.rpc("interview_allowance", { p_student: sid, p_kind: "english" });
      return [sid, (data as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 }] as const;
    })),
  ]);
  const allow = new Map(allowances);
  const bySt = new Map<string, Session[]>();
  for (const s of (sessions ?? []) as Session[]) bySt.set(s.student_id, [...(bySt.get(s.student_id) ?? []), s]);

  return (
    <>
      <div>
        <p className="small muted"><Link href={HOME[me.role]}>← Back</Link></p>
        <h1>Interviews</h1>
        <p className="muted">
          {batch.name}. English interviews are AI practice interviews (2 attempts each; you can grant one more with a reason).
          Technical interviews run on NG&apos;s tool and count when the student starts one; enter the result here until NG sends results automatically. It goes on the attempt they started.
        </p>
      </div>

      <section className="card stack">
        <ListHead title="Students">
          <AddTechnicalResult students={students.map((s) => ({ id: s.studentId, label: s.name, detail: s.email }))} />
        </ListHead>
        {students.length > 8 && <ListSearch value={q} label="Search students" placeholder="Type part of a name or email" />}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Student</th><th>English attempts</th><th>Best English</th><th>Latest technical</th><th></th></tr></thead>
            <tbody>
              {shown.map((s) => {
                const list = bySt.get(s.studentId) ?? [];
                const english = list.filter((x) => x.kind === "english");
                const best = english.filter((x) => x.percent !== null).sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))[0];
                const tech = list.find((x) => x.kind === "technical");
                const a = allow.get(s.studentId) ?? { used: 0, allowed: 2 };
                return (
                  <tr key={s.studentId}>
                    <td>{s.name}</td>
                    <td>{a.used} of {a.allowed}{a.used >= a.allowed && <span className="chip warn" style={{ marginLeft: 6 }}>none left</span>}</td>
                    <td>{best ? <Link href={`/interview/${best.id}`}>{best.percent}% · {best.band}</Link> : english.length ? <Link href={`/interview/${english[0].id}`}>No score yet</Link> : <span className="muted">Not taken</span>}</td>
                    <td>{!tech ? <span className="muted">None</span>
                      : tech.state === "started" ? <span className="chip warn">Started, result needed</span>
                      : <Link href={`/interview/${tech.id}`}>{tech.percent}%{tech.band ? ` · ${tech.band}` : ""}</Link>}</td>
                    <td>
                      <FormDialog label="Manage" title={`${s.name}: interviews`} variant="secondary" small>
                        <Tabs tabs={[
                          { label: "Extra English attempt", content: (
                            <ActionForm action={grantAttempt} hidden={{ student: s.studentId, kind: "english" }} label="Grant one more attempt" variant="primary">
                              <label className="small">Reason (the student sees this)
                                <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Was unwell during attempt 2" />
                              </label>
                            </ActionForm>
                          ) },
                          { label: "Technical result", content: (
                            <ActionForm action={recordTechnical} hidden={{ student: s.studentId }} label="Save result" variant="primary">
                              <label className="small">Date of the interview <input name="taken_on" type="date" required /></label>
                              <label className="small">Score (0–100) <input name="percent" type="number" min={0} max={100} required /></label>
                              <label className="small">Result (optional) <input name="band" maxLength={60} placeholder="e.g. Cleared, Needs practice" /></label>
                              <label className="small">What happened (optional)
                                <textarea name="notes" rows={6} maxLength={20000} placeholder="Paste the interviewer's notes or feedback here." />
                              </label>
                            </ActionForm>
                          ) },
                        ]} />
                      </FormDialog>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {students.length === 0
          ? <p className="muted">No students in this batch yet.</p>
          : <ListFoot page={page} size={STUDENT_PAGE} shown={shown.length} hasNext={hasNext}
              prevHref={pageHref(path, sp, page - 1)} nextHref={pageHref(path, sp, page + 1)} searching={!!q} clearHref={clearHref(path, sp)} />}
      </section>
    </>
  );
}
