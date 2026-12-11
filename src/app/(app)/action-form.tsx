"use client";
import { useActionState } from "react";

type Result = { ok: boolean; message?: string };

/**
 * A small form that runs one server action and shows its result next to the
 * button. Used for every "do one thing" button in the app, so they all behave
 * and read the same way.
 */
export function ActionForm<R extends Result>({
  action,
  hidden = {},
  label,
  pendingLabel = "Working…",
  variant = "secondary",
  confirm,
  children,
  note,
}: {
  action: (prev: R | null, form: FormData) => Promise<R>;
  hidden?: Record<string, string>;
  label: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary";
  confirm?: string;
  children?: React.ReactNode;
  note?: string;
}) {
  const [state, run, pending] = useActionState<R | null, FormData>(action, null);
  return (
    <form
      action={run}
      className="stack"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <div>
        <button className={`btn ${variant}`} type="submit" disabled={pending} aria-busy={pending}>
          {pending ? pendingLabel : label}
        </button>
        {note && pending && <span className="small muted" style={{ marginLeft: 8 }}>{note}</span>}
      </div>
      {state?.message && (
        <p className={`notice ${state.ok ? "info" : "error"}`} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>
          {state.message}
        </p>
      )}
    </form>
  );
}
