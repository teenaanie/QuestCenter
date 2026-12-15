import { PagedList } from "../../paged";
import { FormDialog, ListHead } from "../../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { requireStudentView, studentBatches } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";
import { ActionForm } from "../../action-form";
import { answerFeedback } from "../../talk/actions";
import { TOPIC, STATUS, when, type RequestRow } from "../../talk/shared";
import { NewRequest } from "./new-request";
import type { Question } from "@/lib/feedback";

export const metadata: Metadata = { title: "Talk to Us" };
export const instant = false;

type FormRow = { id: string; title: string; closes_on: string | null; questions: Question[] };

export default async function TalkPage() {
  const me = await requireStudentView();
  const supabase = await createClient();
  const [[batch], requests, days] = await Promise.all([
    studentBatches(me),
    supabase.from("support_request").select("*").eq("student_id", me.profileId).order("updated_at", { ascending: false }).limit(30),
    getSetting<number>("support.response_days", 2),
  ]);
  const [forms, answered, teachers, place] = batch ? await Promise.all([
    supabase.from("feedback_form").select("id, title, closes_on, questions").eq("batch_id", batch.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("feedback_response").select("form_id").eq("student_id", me.profileId),
    supabase.from("batch_teacher").select("teacher:teacher_id(id, full_name)").eq("batch_id", batch.id),
    supabase.from("enrolment").select("status").eq("batch_id", batch.id).eq("student_id", me.profileId).maybeSingle(),
  ]) : [null, null, null, null];
  // After the course, only the end-of-course form is still for them.
  const alumni = place?.data?.status === "completed";
  const done = new Set((answered?.data ?? []).map((a) => a.form_id));
  const today = new Date().toISOString().slice(0, 10);
  const open = ((forms?.data ?? []) as FormRow[]).filter((f) => !done.has(f.id) && (!f.closes_on || f.closes_on >= today)
    && (!alumni || f.title === "End of course feedback"));
  const teacherList = (teachers?.data ?? []).flatMap((t) => {
    const p = Array.isArray(t.teacher) ? t.teacher[0] : t.teacher;
    return p ? [{ id: p.id as string, name: p.full_name as string }] : [];
  });

  return (
    <>
      <div>
        <h1>Talk to Us</h1>
        <p className="muted">
          Stuck, worried about finishing, thinking about placement, or something doesn&apos;t feel right? Tell the TQC team.
          We reply within {days} working days.
        </p>
      </div>

      {open.map((f) => (
        <section key={f.id} className="card accent stack">
          <h2>{f.title}</h2>
          <p className="small muted" style={{ margin: 0 }}>Feedback for your teacher and course. Your teacher sees only combined answers, never your name. TQC&apos;s team can see who answered.</p>
          <ActionForm action={answerFeedback} hidden={{ formId: f.id }} label="Send feedback" pendingLabel="Sending…" variant="primary">
            {f.questions.map((q) => q.kind === "rating" ? (
              <fieldset key={q.id} style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="small" style={{ marginBottom: 4 }}>{q.label}</legend>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} style={{ display: "flex", gap: 4, alignItems: "center", fontWeight: 400 }}>
                      <input type="radio" name={q.id} value={n} style={{ width: "auto", minHeight: 0 }} /> {n}
                    </label>
                  ))}
                  <span className="small muted">1 = poor, 5 = excellent</span>
                </div>
              </fieldset>
            ) : q.kind === "choice" ? (
              <fieldset key={q.id} style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="small" style={{ marginBottom: 4 }}>{q.label}</legend>
                <div className="stack" style={{ gap: 4 }}>
                  {q.options.map((o) => (
                    <label key={o} style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                      <input type="radio" name={q.id} value={o} style={{ width: "auto", minHeight: 0 }} /> {o}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <div key={q.id}>
                <label htmlFor={`${f.id}-${q.id}`}>{q.label}</label>
                <textarea id={`${f.id}-${q.id}`} name={q.id} rows={2} maxLength={1000} />
              </div>
            ))}
          </ActionForm>
        </section>
      ))}

      <section className="card stack">
        <ListHead title="Your conversations">
          <FormDialog label="+ Start a conversation" title="Start a conversation"><NewRequest teachers={teacherList} /></FormDialog>
        </ListHead>
        {(requests.data ?? []).length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing yet. Start a conversation whenever you need help with the course, placement or anything else.</p>}
      {(requests.data ?? []).length > 0 && (
        <>
          <PagedList className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }} items={((requests.data ?? []) as RequestRow[]).map((r) => (
              <li key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>
                  <Link href={`/student/talk/${r.id}`}>{r.subject}</Link>
                  <br /><span className="small muted">{TOPIC[r.topic]} · {when(r.updated_at)}</span>
                </span>
                <span className={`chip ${STATUS[r.status].chip}`}>{STATUS[r.status].label}</span>
              </li>
            ))} />
        </>
      )}
      </section>

      <p className="small muted">
        In an emergency, or if you feel unsafe, call Tele-MANAS on <a href="tel:14416">14416</a> (free, any time). Talk to Us is guidance, not a mental-health service.
      </p>
    </>
  );
}
