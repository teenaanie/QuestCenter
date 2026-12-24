"use client";
import { useId, useState } from "react";

export type TabItem = {
  label: string;
  content: React.ReactNode;
  /** A short name used in the address (?tab=…) so a tab can be reloaded or shared. */
  id?: string;
  /** One or two plain sentences at the top of the tab saying what it is for. */
  intro?: string;
  /** A small count or word shown beside the label, e.g. "Draft" or 3. */
  badge?: string | number;
};

/**
 * Simple tabs: one panel shows at a time (keyboard: arrow keys).
 * With `urlKey`, the chosen tab is kept in the address (without a page load),
 * and `initial` (the id from the address) picks the tab to open first.
 */
export function Tabs({ tabs, urlKey, initial }: { tabs: TabItem[]; urlKey?: string; initial?: string }) {
  const start = Math.max(0, tabs.findIndex((t) => t.id && t.id === initial));
  const [on, setOn] = useState(start);
  const id = useId();
  const pick = (i: number) => {
    setOn(i);
    const key = tabs[i]?.id;
    if (urlKey && key) {
      const u = new URL(window.location.href);
      u.searchParams.set(urlKey, key);
      window.history.replaceState(null, "", u);
    }
  };
  return (
    <div className="tabs">
      <div role="tablist" className="tab-list" onKeyDown={(e) => {
        if (e.key === "ArrowRight") pick((on + 1) % tabs.length);
        if (e.key === "ArrowLeft") pick((on - 1 + tabs.length) % tabs.length);
      }}>
        {tabs.map((t, i) => (
          <button key={t.label} type="button" role="tab" id={`${id}-t${i}`} aria-selected={on === i} aria-controls={`${id}-p${i}`}
            tabIndex={on === i ? 0 : -1} className="tab" onClick={() => pick(i)}>
            {t.label}
            {t.badge !== undefined && t.badge !== "" && <span className="tab-badge">{t.badge}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.label} role="tabpanel" id={`${id}-p${i}`} aria-labelledby={`${id}-t${i}`} hidden={on !== i} className="tab-panel">
          {t.intro && <p className="tab-intro">{t.intro}</p>}
          {t.content}
        </div>
      ))}
    </div>
  );
}
