"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { openRequest, type Result } from "../../talk/actions";

const DRAFT_KEY = "thequestconnect:talk-draft";
type Draft = { topic?: string; mode?: string; subject?: string; body?: string; preferredTime?: string; aboutTeacher?: string };

/**
 * A new Talk to Us request. What the student types is kept in this browser tab
 * (sessionStorage) until it is sent, so a sign-out or a failed send never costs
 * them their message.
 */
export function NewRequest({ teachers }: { teachers: { id: string; name: string }[] }) {
  const [state, run, pending] = useActionState<Result | null, FormData>(openRequest, null);
  const [topic, setTopic] = useState("course");
  const [mode, setMode] = useState("written");
  // Step 1 picks what it's about; step 2 is the message.
  const [step, setStep] = useState<1 | 2>(1);
  // After a successful send, the next conversation starts at step 1 again.
  const [seen, setSeen] = useState(state);
  if (state !== seen) { setSeen(state); if (state?.ok) setStep(1); }
  const formRef = useRef<HTMLFormElement>(null);
  // The draft being put back, until its topic and mode are in state.
  const restoring = useRef<Draft | null>(null);

  // Put back an unsent draft after the page loads.
  useEffect(() => {
    let d: Draft = {};
    try { d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as Draft; } catch { return; }
    const f = formRef.current;
    if (!f || !(d.subject || d.body || d.preferredTime)) return;
    restoring.current = d;
    // In a dialog: open it so the student sees their unsent message.
    f.dispatchEvent(new CustomEvent("dialog-open", { bubbles: true }));
    /* eslint-disable react-hooks/set-state-in-effect -- restoring a saved draft once, after mount */
    if (d.topic) setTopic(d.topic);
    if (d.mode) setMode(d.mode);
    setStep(2);
    /* eslint-enable react-hooks/set-state-in-effect */
    for (const k of ["subject", "body", "preferredTime"] as const) {
      const el = f.elements.namedItem(k) as HTMLInputElement | HTMLTextAreaElement | null;
      if (el && d[k]) el.value = d[k];
    }
    if (d.aboutTeacher) requestAnimationFrame(() => {
      const el = f.elements.namedItem("aboutTeacher") as HTMLSelectElement | null;
      if (el) el.value = d.aboutTeacher!;
    });
  }, []);

  // A successful send clears the draft and the form.
  useEffect(() => {
    if (state?.ok) {
      sessionStorage.removeItem(DRAFT_KEY);
      formRef.current?.reset();
    }
  }, [state]);

  const save = () => {
    const f = formRef.current;
    if (!f) return;
    const r = restoring.current;
    if (r) {
      // Don't overwrite the saved draft before its topic and mode are back.
      if ((r.topic && r.topic !== topic) || (r.mode && r.mode !== mode)) return;
      restoring.current = null;
    }
    const v = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | null)?.value ?? "";
    const d: Draft = { topic, mode, subject: v("subject"), body: v("body"), preferredTime: v("preferredTime"), aboutTeacher: v("aboutTeacher") };
    if (d.subject || d.body || d.preferredTime) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else sessionStorage.removeItem(DRAFT_KEY);
  };
  // Topic and mode live in state, so save after they change too.
  useEffect(save, [topic, mode]);

  return (
    <form ref={formRef} onInput={save}
      onSubmit={(e) => {
        // Sent by hand so the fields are never cleared on a failed send.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }} className="stack" style={{ gap: 10 }}>
      <p className="small muted" style={{ margin: 0 }}>Step {step} of 2: {step === 1 ? "what is it about?" : "your message"}</p>
      <div hidden={step !== 1} className="stack" style={{ gap: 10 }}>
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
      <div><button type="button" className="btn primary" onClick={() => setStep(2)}>Next</button></div>
      </div>
      <div hidden={step !== 2} className="stack" style={{ gap: 10 }}>
      {topic === "concern" && (
        <p className="notice info" style={{ margin: 0 }}>
          If you feel unsafe or overwhelmed right now, please call <strong>Tele-MANAS on <a href="tel:14416">14416</a></strong>: free, any time.
        </p>
      )}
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
          <input type="radio" name="mode" value="written" checked={mode === "written"} onChange={() => setMode("written")} style={{ width: "auto", minHeight: 0 }} /> A written reply here
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="radio" name="mode" value="call" checked={mode === "call"} onChange={() => setMode("call")} style={{ width: "auto", minHeight: 0 }} /> A call or meeting
        </label>
      </fieldset>
      {/* Always in the page (hidden for a written reply) so a saved draft can fill it. */}
      <div hidden={mode !== "call"}>
        <label htmlFor="preferredTime">When is a good time to call you?</label>
        <input id="preferredTime" name="preferredTime" maxLength={120} required={mode === "call"} placeholder="e.g. weekday evenings after 6" />
      </div>
      {state?.helpline && (
        <p className="notice error" role="alert" style={{ margin: 0 }}>
          You&apos;re not alone. If you feel unsafe or overwhelmed right now, please call <strong>Tele-MANAS on <a href="tel:14416">14416</a></strong>: free, any time.
          Talk to Us is not an emergency service, but our team has been alerted and will reach out.
        </p>
      )}
      {state?.message && !state.helpline && (
        <p className={`notice ${state.ok ? "info" : "error"}`} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>{state.message}</p>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn secondary" type="button" onClick={() => setStep(1)}>Back</button>
        <button className="btn primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Send to TQC"}</button>
      </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Only you, the TQC team and the person they ask to help can read this. Your college or organisation never sees it.
      </p>
    </form>
  );
}
