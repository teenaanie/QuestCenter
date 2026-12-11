"use client";
import { useRef } from "react";

export type Template = { id: string; title: string; description: string | null; text: string };

/**
 * Title and questions for a new feedback form. Choosing a template fills both;
 * the teacher can then change any line before opening the form.
 */
export function FormEditor({ templates, defaultTitle, defaultText }: { templates: Template[]; defaultTitle: string; defaultText: string }) {
  const title = useRef<HTMLInputElement>(null);
  const questions = useRef<HTMLTextAreaElement>(null);
  const note = useRef<HTMLParagraphElement>(null);

  return (
    <>
      {templates.length > 0 && (
        <div>
          <label htmlFor="template">Start from a template (optional)</label>
          <select id="template" defaultValue="" onChange={(e) => {
            const t = templates.find((x) => x.id === e.target.value);
            if (!t || !title.current || !questions.current) return;
            const edited = questions.current.value.trim() !== defaultText.trim() && questions.current.value.trim() !== "";
            if (edited && !templates.some((x) => x.text === questions.current!.value)
                && !window.confirm("Replace the questions you've written with this template?")) {
              e.target.value = "";
              return;
            }
            title.current.value = `${t.title}: ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`;
            questions.current.value = t.text;
            if (note.current) note.current.textContent = t.description ?? "";
          }}>
            <option value="">Choose a template…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <p ref={note} className="small muted" style={{ margin: "4px 0 0" }} aria-live="polite" />
        </div>
      )}
      <label htmlFor="title">Title</label>
      <input ref={title} id="title" name="title" maxLength={140} required defaultValue={defaultTitle} />
      <label htmlFor="questions">Questions, one per line</label>
      <textarea ref={questions} id="questions" name="questions" rows={7} defaultValue={defaultText} />
      <p className="small muted" style={{ margin: 0 }}>
        Each line is a 1 to 5 rating. Start a line with <strong>*</strong> for a written answer, or with <strong>?</strong> for
        one choice, with 2 to 6 options after <strong>|</strong>, e.g. <code>? How is the pace? | Too slow | Just right | Too fast</code>
      </p>
    </>
  );
}
