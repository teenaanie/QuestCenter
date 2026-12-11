import { FormDialog } from "../../form-dialog";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { questionsToText, type Question } from "@/lib/feedback";
import { ActionForm } from "../../action-form";
import { saveTemplate } from "./actions";

export const metadata: Metadata = { title: "Feedback templates" };
export const instant = false;

const HELP = (
  <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
    <li>One question per line. A plain line is a 1 to 5 rating.</li>
    <li>Start with <code>*</code> for a written answer: <code>* What should we change?</code></li>
    <li>Start with <code>?</code> for one choice, options after <code>|</code> (2 to 6): <code>? How is the pace? | Too slow | Just right | Too fast</code></li>
  </ul>
);

type Row = { id: string; title: string; description: string | null; questions: Question[]; sort: number; active: boolean; updated_at: string };

function Fields({ t }: { t?: Row }) {
  const id = t?.id ?? "new";
  return (
    <>
      <label htmlFor={`title-${id}`}>Title</label>
      <input id={`title-${id}`} name="title" required minLength={3} maxLength={80} defaultValue={t?.title ?? ""} />
      <label htmlFor={`desc-${id}`}>When to use it (shown to teachers)</label>
      <input id={`desc-${id}`} name="description" maxLength={300} defaultValue={t?.description ?? ""} />
      <label htmlFor={`q-${id}`}>Questions, one per line</label>
      <textarea id={`q-${id}`} name="questions" rows={7} required defaultValue={t ? questionsToText(t.questions) : ""} />
      {HELP}
      <div className="grid cols-2" style={{ gap: 8 }}>
        <label className="small">Order in the list <input name="sort" type="number" min={1} max={999} defaultValue={t?.sort ?? 100} /></label>
        <label className="small">Status <select name="active" defaultValue={t && !t.active ? "0" : "1"}>
          <option value="1">Offered to teachers</option>
          <option value="0">Retired (hidden from teachers)</option>
        </select></label>
      </div>
    </>
  );
}

/** The library teachers start feedback forms from. Changes apply to new forms only; open forms keep their questions. */
export default async function FeedbackTemplates() {
  await requireRole("ops", "super_admin");
  const supabase = await createClient();
  const { data } = await supabase.from("feedback_template").select("id, title, description, questions, sort, active, updated_at").order("sort").order("title");
  const rows = (data ?? []) as Row[];
  const kinds = (q: Question[]) => {
    const n = (k: Question["kind"]) => q.filter((x) => x.kind === k).length;
    return [`${n("rating")} rating`, `${n("choice")} choice`, `${n("text")} written`].filter((s) => !s.startsWith("0 ")).join(" · ");
  };

  return (
    <>
      <div>
        <div className="list-head"><h1 style={{ margin: 0 }}>Feedback templates</h1><FormDialog label="+ Add template" title="Add a feedback template"><ActionForm action={saveTemplate} label="Add template" pendingLabel="Adding…" variant="primary">
          <Fields />
        </ActionForm></FormDialog></div>
        <p className="muted">Teachers pick one of these when they open a feedback form, then adjust it. Editing a template changes new forms only.</p>
      </div>

      {rows.length === 0 && <p className="card">No templates yet. Use Add template to add the first one.</p>}
      {rows.map((t) => (
        <section key={t.id} className="card stack" aria-label={t.title}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>{t.title} {!t.active && <span className="chip">Retired</span>}</h2>
            <span className="small muted">{t.questions.length} questions · {kinds(t.questions)}</span>
          </div>
          {t.description && <p className="small muted" style={{ margin: 0 }}>{t.description}</p>}
          <ol className="small" style={{ margin: 0 }}>
            {t.questions.map((q) => (
              <li key={q.id}>{q.label}{" "}
                <span className="muted">
                  ({q.kind === "rating" ? "rating 1–5" : q.kind === "text" ? "written" : `choice: ${q.options.join(" / ")}`})
                </span>
              </li>
            ))}
          </ol>
          <div><FormDialog label="Edit" title={`Edit "${t.title}"`} variant="secondary" small><ActionForm action={saveTemplate} hidden={{ id: t.id, seen_at: t.updated_at }} label="Save template" pendingLabel="Saving…" resetOnSuccess={false}>
              <Fields t={t} />
            </ActionForm></FormDialog></div>
        </section>
      ))}

    </>
  );
}
