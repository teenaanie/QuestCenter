"use client";
import { useEffect, useId, useState } from "react";

/**
 * A card that folds away (accordion). The title stays visible with a count, so
 * people can see there is more on the page. Each card remembers, on this device,
 * whether it was last left open or closed. A link to an element inside it opens it.
 */
export function FoldCard({ id, title, count, defaultOpen = false, actions, children }: {
  /** Stable name for remembering open/closed, e.g. "batch-content". */
  id: string;
  title: React.ReactNode;
  count?: number;
  defaultOpen?: boolean;
  /** Buttons shown beside the title, open or not (e.g. "+ Add link"). */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const key = `fold:${id}`;

  /* eslint-disable react-hooks/set-state-in-effect -- restoring the saved open/closed state once, after mount */
  useEffect(() => {
    const saved = window.localStorage.getItem(key);
    const hash = window.location.hash.slice(1);
    const holdsTarget = !!hash && !!document.getElementById(bodyId)?.querySelector(`#${CSS.escape(hash)}`);
    if (holdsTarget) setOpen(true);
    else if (saved === "1" || saved === "0") setOpen(saved === "1");
  }, [key, bodyId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function toggle() {
    setOpen((o) => {
      window.localStorage.setItem(key, o ? "0" : "1");
      return !o;
    });
  }

  return (
    <section className={`card stack fold${open ? " open" : ""}`}>
      <div className="list-head">
        <h2 style={{ margin: 0 }}>
          <button type="button" className="fold-toggle" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
            <span className="fold-caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
            <span>{title}{typeof count === "number" && <span className="fold-count"> ({count})</span>}</span>
          </button>
        </h2>
        {actions && <div className="list-head-actions">{actions}</div>}
      </div>
      <div id={bodyId} className="stack" hidden={!open}>{children}</div>
    </section>
  );
}
