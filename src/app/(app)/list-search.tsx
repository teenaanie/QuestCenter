"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * A search box for a list. Typing updates `?q=` in the address (after a short
 * pause), keeping the page's other filters, so the server filters the list and
 * the search can be bookmarked or shared. Changing the search starts the list
 * from the top again (drops `limit`).
 */
export function ListSearch({ value, label = "Search", placeholder = "Type to search…", param = "q" }: {
  value: string; label?: string; placeholder?: string; param?: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [pending, start] = useTransition();
  const typed = useRef(false);

  // The address changed some other way (e.g. "Clear the search"): show it.
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }

  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      const v = text.trim();
      if ((sp.get(param) ?? "") === v) return;
      if (v) sp.set(param, v); else sp.delete(param);
      sp.delete("limit");
      start(() => router.replace(`${path}${sp.size ? `?${sp}` : ""}`, { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
  }, [text, param, path, router]);

  return (
    <label className="small list-search" style={{ flex: "2 1 220px" }}>
      {label}
      <span className="list-search-box">
        <input type="search" name={param} value={text} maxLength={80} placeholder={placeholder}
          onChange={(e) => { typed.current = true; setText(e.target.value); }} aria-busy={pending || undefined} />
        {pending && <span className="small muted" aria-live="polite">Searching…</span>}
      </span>
    </label>
  );
}
