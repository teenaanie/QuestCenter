"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A list's "Add" (or "Edit") button. The form opens in a dialog on top of the
 * list, a full-screen sheet on phones, instead of sitting under the list.
 * It closes by itself when the form inside saves (ActionForm sends
 * "action-done"), and the saved message shows as a short notice at the foot of
 * the screen, so it never pushes the list's buttons around.
 */
export function FormDialog({ label, title, children, variant = "primary", small = false }: {
  label: string;
  title: string;
  children: React.ReactNode;
  variant?: "primary" | "secondary";
  small?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onDone = (e: Event) => {
      setDone((e as CustomEvent<string>).detail || "Saved.");
      d.close();
    };
    const onOpen = () => { if (!d.open) d.showModal(); };
    d.addEventListener("action-done", onDone);
    d.addEventListener("dialog-open", onOpen);
    // The Save bar pins just under the title bar; tell it how tall the title bar is.
    const head = d.querySelector<HTMLElement>(".sheet-head");
    const ro = head ? new ResizeObserver(() => d.style.setProperty("--sheet-head-h", `${head.offsetHeight}px`)) : null;
    if (head && ro) ro.observe(head);
    return () => { d.removeEventListener("action-done", onDone); d.removeEventListener("dialog-open", onOpen); ro?.disconnect(); };
  }, []);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 6000);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <span className="form-dialog">
      <button type="button" className={`btn ${variant}${small ? " small-btn" : ""}`}
        onClick={() => { setDone(null); ref.current?.showModal(); }}>
        {label}
      </button>
      {done && (
        <span className="toast" role="status">
          {done}
          <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setDone(null)}>×</button>
        </span>
      )}
      <dialog ref={ref} className="sheet" aria-label={title}
        onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}>
        <div className="sheet-body stack">
          <div className="sheet-head">
            <h2 style={{ margin: 0 }}>{title}</h2>
            <button type="button" className="btn secondary small-btn" onClick={() => ref.current?.close()} aria-label="Close">Close</button>
          </div>
          {children}
        </div>
      </dialog>
    </span>
  );
}

/** A heading with its list's Add button on the right. */
export function ListHead({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="list-head">
      <h2 style={{ margin: 0 }}>{title}</h2>
      {children && <div className="list-head-actions">{children}</div>}
    </div>
  );
}
