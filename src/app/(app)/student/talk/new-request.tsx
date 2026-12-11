"use client";
import { useActionState, useState } from "react";
import { openRequest, type Result } from "../../talk/actions";

export function NewRequest({ teachers }: { teachers: { id: string; name: string }[] }) {
  const [state, run, pending] = useActionState<Result | null, FormData>(openRequest, null);
  const [topic, setTopic] = useState("course");

  return (
    <form action={run} className="card stack" style={{ gap: 10 }}>
      <h2>Start a conversation</h2>
      <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ marginBottom: 4 }}>What is it about?</legend>
        {[
          ["course", "Finishing the course: falling behind, a hard topic, time or exams"],
          ["placement", "Placement and jobs"],
          ["other", "Something else about the course"],
          ["teacher_feedback", "Feedback about a teacher or class"],
          ["concern", "A concern or complaint"],
        ].map(([v, l]) => (
          <label key={v} style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
            <input type="radio" name="topic" value={v} checked={topic === v} onChange={() => setTopic(v)} style={{ width: "auto", minHeight: 0 }} />
            {l}
          </label>
        ))}
      </fieldset>
      {(topic === "concern" || topic === "teacher_feedback") && (
        <p className="notice info" style={{ margin: 0 }}>This goes only to the TQC founder. Your teacher will not see it.</p>
      )}
      {(topic === "concern" || topic === "teacher_feedback") && teachers.length > 0 && (
        <div>
          <label htmlFor="aboutTeacher">Is it about one of your teachers?</label>
          <select id="aboutTeacher" name="aboutTeacher" defaultValue="">
            <option value="">{topic === "teacher_feedback" ? "Not one teacher in particular" : "No"}</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>Yes, {t.name}</option>)}
          </select>
          <p className="small muted" style={{ margin: "4px 0 0" }}>If yes, that teacher will never see it. Only the TQC team does.</p>
        </div>
      )}
      <div>
        <label htmlFor="subject">Subject</label>
        <input id="subject" name="subject" maxLength={140} required placeholder="e.g. I missed two weeks because of exams" />
      </div>
      <div>
        <label htmlFor="body">Tell us more</label>
        <textarea id="body" name="body" rows={4} maxLength={4000} required />
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ marginBottom: 4 }}>How should we reply?</legend>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="radio" name="mode" value="written" defaultChecked style={{ width: "auto", minHeight: 0 }} /> A written reply here
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="radio" name="mode" value="call" style={{ width: "auto", minHeight: 0 }} /> A call or meeting
        </label>
      </fieldset>
      {state?.helpline && (
        <p className="notice error" role="alert" style={{ margin: 0 }}>
          You&apos;re not alone. If you feel unsafe or overwhelmed right now, please call <strong>Tele-MANAS on <a href="tel:14416">14416</a></strong>: free, any time.
          Talk to Us is not an emergency service, but our team has been alerted and will reach out.
        </p>
      )}
      {state?.message && !state.helpline && (
        <p className={`notice ${state.ok ? "info" : "error"}`} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>{state.message}</p>
      )}
      <div>
        <button className="btn primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Send to TQC"}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Only you, the TQC team and the person they ask to help can read this. Your college or organisation never sees it.
      </p>
    </form>
  );
}
