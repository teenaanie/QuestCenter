"use client";
import { useEffect, useId, useState } from "react";

/**
 * A card that folds away (accordion). The title stays visible with a count, so
 * people can see there is more on the page. Every section starts closed each
 * time a page loads (nothing is remembered between visits), so a long page
 * reads as a short list of headings. A link to an element inside it opens it.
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
  // defaultOpen is kept for older call sites but no longer opens a section.
  void defaultOpen;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  // Only the end-to-end tests set this (to see every section open); the app never writes it.
  const key = `fold-test:${id}`;

  /* eslint-disable react-hooks/set-state-in-effect -- restoring the saved open/closed state once, after mount */
  useEffect(() => {
    const saved = window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
    const hash = window.location.hash.slice(1);
    const holdsTarget = !!hash && !!document.getElementById(bodyId)?.querySelector(`#${CSS.escape(hash)}`);
    if (holdsTarget) setOpen(true);
    else if (saved === "1") setOpen(true);
  }, [key, bodyId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function toggle() {
    setOpen((o) => !o);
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
