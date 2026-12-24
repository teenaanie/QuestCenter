import { FormDialog } from "../../../form-dialog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getBatch } from "@/lib/plans";
import { ActionForm } from "../../../action-form";
import { PagedBlocks } from "../../../paged";
import { createFeedbackForm } from "../../../talk/actions";
import { fmt } from "../plan/fmt";
import { FormEditor } from "./form-editor";
import { questionsToText, type Question } from "@/lib/feedback";

export const metadata: Metadata = { title: "Feedback" };
export const instant = false;

type Summary = {
  responses: number;
  comments_hidden: boolean;
  questions: {
    id: string; label: string; kind: "rating" | "text" | "choice";
    average?: number | null; count?: number; comments?: string[]; options?: { label: string; count: number }[];
  }[];
};

const DEFAULT_QUESTIONS = [
  "How clear were this week's classes?",
  "? Is the pace right for you? | Too slow | Just right | Too fast",
  "How helpful is your teacher when you're stuck?",
  "* What should we change or keep doing?",
].join("\n");

export default async function FeedbackPage({ params }: PageProps<"/batch/[id]/feedback">) {
  const me = await requireRole("teacher", "ops", "super_admin");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch) notFound();
  const supabase = await createClient();
  const { data: forms } = await supabase.from("feedback_form").select("id, title, closes_on, created_at")
    .eq("batch_id", batch.id).order("created_at", { ascending: false }).limit(20);
  const summaries = await Promise.all((forms ?? []).map(async (f) => {
    const { data } = await supabase.rpc("feedback_summary", { p_form: f.id });
    return { form: f, summary: data as Summary | null };
  }));
  const isOps = me.role !== "teacher";
  // Ops and founders can see who answered (never what each person said, here).
  const answered = new Map<string, string[]>();
  if (isOps && forms?.length) {
    const { data: rows } = await supabase.from("feedback_response").select("form_id, student:student_id(full_name)")
      .in("form_id", forms.map((f) => f.id)).limit(2000);
    for (const row of rows ?? []) {
      const st = Array.isArray(row.student) ? row.student[0] : row.student;
      const list = answered.get(row.form_id as string) ?? [];
      list.push((st as { full_name: string } | null)?.full_name ?? "A student");
      answered.set(row.form_id as string, list);
    }
  }
  const { data: tpl } = await supabase.from("feedback_template").select("id, title, description, questions")
    .eq("active", true).order("sort").limit(30);
  const templates = (tpl ?? []).map((t) => ({ id: t.id as string, title: t.title as string, description: t.description as string | null,
    text: questionsToText(t.questions as Question[]) }));

  return (
    <>
      <div>
        <p className="small muted"><Link href={isOps ? "/ops" : "/teacher"}>← Back</Link></p>
        <div className="list-head"><h1 style={{ margin: 0 }}>Feedback</h1><FormDialog label="+ Ask for feedback" title="Ask for feedback">
        <p className="small muted" style={{ margin: 0 }}>Every student in the batch gets an alert when you open a form.</p>
        <ActionForm action={createFeedbackForm} hidden={{ batchId: batch.id }} label="Open the form" pendingLabel="Opening…" variant="primary">
          <FormEditor templates={templates}
            defaultTitle={`Check-in: ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`}
            defaultText={DEFAULT_QUESTIONS} />
          <label htmlFor="closes_on">Closes on (optional)</label>
          <input id="closes_on" name="closes_on" type="date" />
        </ActionForm>
        </FormDialog></div>
        <p className="muted">
          {batch.name}. Students answer anonymously: you see averages, and comments once at least 3 students have answered.
          {isOps && " TQC's team can see who answered each form, below, to follow up on concerns. Teachers never see names."}
        </p>
      </div>

      <PagedBlocks size={5} items={summaries.map(({ form, summary }) => (
        <section key={form.id} className="card stack">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h2>{form.title}</h2>
            <span className="small muted">
              {summary?.responses ?? 0} answers{form.closes_on ? ` · closes ${fmt(form.closes_on)}` : ""}
            </span>
          </div>
          {summary?.questions.map((q) => q.kind === "choice" ? (
            <div key={q.id}>
              <div className="small">{q.label} <span className="muted">({q.count ?? 0})</span></div>
              <ul className="stack" style={{ listStyle: "none", padding: 0, margin: "4px 0 0", gap: 4 }}>
                {(q.options ?? []).map((o) => {
                  const pct = q.count ? Math.round((100 * o.count) / q.count) : 0;
                  return (
                    <li key={o.label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="small" style={{ flex: "0 0 140px" }}>{o.label}</span>
                      <div aria-hidden style={{ flex: "0 1 160px", height: 8, background: "var(--teal-50)", borderRadius: 4 }}>
                        <div style={{ width: `${pct}%`, height: 8, background: "var(--teal-500)", borderRadius: 4 }} />
                      </div>
                      <span className="small"><strong>{o.count}</strong> <span className="muted">({pct}%)</span></span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : q.kind === "rating" ? (
            <div key={q.id}>
              <div className="small">{q.label}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div aria-hidden style={{ flex: "0 1 220px", height: 8, background: "var(--teal-50)", borderRadius: 4 }}>
                  <div style={{ width: `${((q.average ?? 0) / 5) * 100}%`, height: 8, background: "var(--teal-500)", borderRadius: 4 }} />
                </div>
                <strong>{q.average ?? "–"}</strong><span className="small muted">/ 5 ({q.count ?? 0})</span>
              </div>
            </div>
          ) : (
            <div key={q.id}>
              <div className="small">{q.label}</div>
              {summary.comments_hidden ? (
                <p className="small muted" style={{ margin: 0 }}>Comments appear once at least 3 students have answered.</p>
              ) : (q.comments ?? []).length === 0 ? <p className="small muted" style={{ margin: 0 }}>No comments.</p> : (
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {(q.comments ?? []).map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              )}
            </div>
          ))}
          {isOps && (
            <details>
              <summary className="small">Who answered ({answered.get(form.id)?.length ?? 0})</summary>
              {(answered.get(form.id) ?? []).length ? (
                <p className="small" style={{ margin: "6px 0 0" }}>{[...(answered.get(form.id) ?? [])].sort().join(", ")}</p>
              ) : <p className="small muted" style={{ margin: "6px 0 0" }}>No answers yet.</p>}
            </details>
          )}
        </section>
      ))} />

    </>
  );
}
