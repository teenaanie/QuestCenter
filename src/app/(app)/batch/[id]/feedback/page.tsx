import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getBatch } from "@/lib/plans";
import { ActionForm } from "../../../action-form";
import { createFeedbackForm } from "../../../talk/actions";
import { fmt } from "../plan/fmt";

export const metadata: Metadata = { title: "Feedback" };
export const instant = false;

type Summary = {
  responses: number;
  comments_hidden: boolean;
  questions: { id: string; label: string; kind: "rating" | "text"; average?: number | null; count?: number; comments?: string[] }[];
};

const DEFAULT_QUESTIONS = [
  "How clear were this week's classes?",
  "Is the pace right for you? (1 = too slow or too fast, 5 = just right)",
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

  return (
    <>
      <div>
        <p className="small muted"><Link href={isOps ? "/ops" : "/teacher"}>← Back</Link></p>
        <h1>Feedback</h1>
        <p className="muted">
          {batch.name}. Students answer anonymously: you see averages, and comments once at least 3 students have answered.
          {isOps && " Ops can see individual answers in the data if a concern needs follow-up."}
        </p>
      </div>

      {summaries.map(({ form, summary }) => (
        <section key={form.id} className="card stack">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h2>{form.title}</h2>
            <span className="small muted">
              {summary?.responses ?? 0} answers{form.closes_on ? ` · closes ${fmt(form.closes_on)}` : ""}
            </span>
          </div>
          {summary?.questions.map((q) => q.kind === "rating" ? (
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
        </section>
      ))}

      <section className="card stack">
        <h2>Ask for feedback</h2>
        <ActionForm action={createFeedbackForm} hidden={{ batchId: batch.id }} label="Open the form" pendingLabel="Opening…" variant="primary">
          <label htmlFor="title">Title</label>
          <input id="title" name="title" maxLength={140} required defaultValue={`Check-in: ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`} />
          <label htmlFor="questions">Questions, one per line</label>
          <textarea id="questions" name="questions" rows={5} defaultValue={DEFAULT_QUESTIONS} />
          <p className="small muted" style={{ margin: 0 }}>Each line is a 1 to 5 rating. Start a line with * for a written answer.</p>
          <label htmlFor="closes_on">Closes on (optional)</label>
          <input id="closes_on" name="closes_on" type="date" />
        </ActionForm>
      </section>
    </>
  );
}
