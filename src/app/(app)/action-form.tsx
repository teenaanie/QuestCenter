"use client";
import { Children, startTransition, useActionState, useEffect, useRef } from "react";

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
  resetOnSuccess = true,
}: {
  action: (prev: R | null, form: FormData) => Promise<R>;
  hidden?: Record<string, string>;
  label: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary";
  confirm?: string;
  children?: React.ReactNode;
  note?: string;
  /** Clear the fields after a successful save (default). Turn off for edit forms. */
  resetOnSuccess?: boolean;
}) {
  // Removing, archiving or ending something is a danger action: red outline, always last.
  const danger = /^(remove|archive|unlink|delete|switch off|end |drop|cancel)/i.test(label);
  const [state, run, pending] = useActionState<R | null, FormData>(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  // A long form (four or more fields) shows its button at the top, so people
  // don't have to scroll to the end to find it. In pop-ups it moves to the title bar.
  const long = Children.toArray(children).length >= 4;
  // Keep what was typed when something goes wrong; clear the form only after a
  // success, so a mistake never costs the person their typing.
  useEffect(() => {
    if (state?.ok && resetOnSuccess) formRef.current?.reset();
    // Tells a surrounding FormDialog to close.
    if (state?.ok) formRef.current?.dispatchEvent(new CustomEvent("action-done", { bubbles: true, detail: state.message }));
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={formRef}
      className={`stack action-form${danger ? " danger-action" : ""}${children ? " has-fields" : ""}${long ? " actions-top" : ""}`}
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <div className="form-actions">
        <button className={`btn ${danger ? "danger" : variant}`} type="submit" disabled={pending} aria-busy={pending}>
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
