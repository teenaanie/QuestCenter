"use client";
import { useActionState } from "react";
import { ask, type AskResult } from "./actions";

/**
 * "Explain simpler" and "Give me an example" under the latest answer (FR-TUT-4).
 * Each sends a follow-up that names the original question, so the tutor finds
 * the same TQC material; it counts as one of the day's questions.
 */
export function FollowUps({ question, remaining }: { question: string; remaining: number }) {
  const [state, run, pending] = useActionState<AskResult | null, FormData>(ask, null);
  const topic = question.length > 300 ? `${question.slice(0, 300)}…` : question;
  const options = [
    { label: "Explain simpler", text: `Please explain that again more simply, in very easy words. My question was: "${topic}"` },
    { label: "Give me an example", text: `Please give me one more small example for this. My question was: "${topic}"` },
  ];
  if (remaining <= 0) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="group" aria-label="Ask a follow-up">
        {options.map((o) => (
          <form key={o.label} action={run}>
            <input type="hidden" name="question" value={o.text} />
            <button className="btn secondary" type="submit" disabled={pending}>{pending ? "Thinking…" : o.label}</button>
          </form>
        ))}
      </div>
      {state && !state.ok && state.message && <p className="notice error" role="alert" style={{ margin: 0 }}>{state.message}</p>}
    </div>
  );
}
