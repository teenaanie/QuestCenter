"use client";
import { useActionState, useRef, useState } from "react";
import { ask, type AskResult } from "./actions";

const HELP = { name: "Tele-MANAS", number: "14416" };

export function AskForm({ remaining }: { remaining: number }) {
  const [state, run, pending] = useActionState<AskResult | null, FormData>(ask, null);
  const [asked, setAsked] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  return (
    <form
      action={(fd) => {
        setAsked(String(fd.get("question") ?? ""));
        run(fd);
        if (ref.current) ref.current.value = "";
      }}
      className="card stack"
      style={{ gap: 8, position: "sticky", bottom: 8 }}
    >
      {pending && asked && (
        <div className="stack" style={{ gap: 4 }}>
          <p className="small muted" style={{ margin: 0 }}>You asked</p>
          <p style={{ margin: 0 }}>{asked}</p>
          <p className="small muted" role="status" style={{ margin: 0 }}>The tutor is thinking…</p>
        </div>
      )}
      {state?.helpline && (
        <p className="notice error" role="alert" style={{ margin: 0 }}>
          You&apos;re not alone. If you feel unsafe or overwhelmed, call <strong>{HELP.name} on <a href={`tel:${HELP.number}`}>{HELP.number}</a></strong>.
          It&apos;s free and open all day and night. You can also write to us through Talk to Us.
        </p>
      )}
      {state && !state.ok && state.message && <p className="notice error" role="alert" style={{ margin: 0 }}>{state.message}</p>}
      <label htmlFor="question">Ask about your course</label>
      <textarea
        ref={ref}
        id="question"
        name="question"
        rows={3}
        maxLength={1000}
        required
        placeholder="e.g. What is the difference between mean and median?"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
        }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span className="small muted">{remaining} questions left today</span>
        <button className="btn primary" type="submit" disabled={pending || remaining <= 0}>
          {pending ? "Thinking…" : "Ask"}
        </button>
      </div>
    </form>
  );
}
