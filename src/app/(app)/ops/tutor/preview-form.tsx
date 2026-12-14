"use client";
import { useActionState, useState } from "react";
import { previewTutor, type PreviewResult } from "./actions";
import { TranslatedAnswer } from "../../translate-answer";

export function PreviewForm({ programmes }: { programmes: { id: string; title: string; chunks: number }[] }) {
  const [state, run, pending] = useActionState<PreviewResult | null, FormData>(previewTutor, null);
  const [pid, setPid] = useState(programmes[0]?.id ?? "");
  const current = programmes.find((p) => p.id === pid);
  const r = state?.reply;

  return (
    <div className="stack">
      <form action={run} className="card stack" style={{ gap: 8 }}>
        <label htmlFor="programmeId">Course</label>
        <select id="programmeId" name="programmeId" value={pid} onChange={(e) => setPid(e.target.value)}>
          {programmes.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.chunks} extracts)</option>)}
        </select>
        <input type="hidden" name="programmeTitle" value={current?.title ?? ""} />
        <label htmlFor="question">Question, as a student would ask it</label>
        <textarea id="question" name="question" rows={3} maxLength={1000} required defaultValue={state?.question} />
        <div>
          <button className="btn primary" type="submit" disabled={pending}>{pending ? "Thinking…" : "Ask"}</button>
        </div>
        {state && !state.ok && <p className="notice error" role="alert" style={{ margin: 0 }}>{state.message}</p>}
      </form>

      {r && (
        <section className="card stack" aria-live="polite">
          <div className="bubble me"><p style={{ margin: 0 }}>{state?.question}</p></div>
          <div className="bubble tutor stack" style={{ gap: 6 }}>
            <TranslatedAnswer key={r.answer} text={r.answer} />
            {r.citations.length > 0 && (
              <p className="small muted" style={{ margin: 0 }}>
                From TQC material: {r.citations.map((c) => `${c.title}${c.heading ? ` (${c.heading})` : ""}`).join(" · ")}
              </p>
            )}
            {r.general && <p className="small muted" style={{ margin: 0 }}>{r.citations.length ? "Some of this is not from TQC material: general explanation." : "Not from TQC material: general explanation."}</p>}
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Flags: {[r.suggestTalkToUs && "suggests Talk to Us", r.distress && "distress: helpline shown"].filter(Boolean).join(", ") || "none"}
          </p>
        </section>
      )}
    </div>
  );
}
