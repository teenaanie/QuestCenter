"use client";
import { useId, useState } from "react";

/** Simple tabs for a dialog or card: one panel shows at a time (keyboard: arrow keys). */
export function Tabs({ tabs }: { tabs: { label: string; content: React.ReactNode }[] }) {
  const [on, setOn] = useState(0);
  const id = useId();
  return (
    <div className="tabs">
      <div role="tablist" className="tab-list" onKeyDown={(e) => {
        if (e.key === "ArrowRight") setOn((on + 1) % tabs.length);
        if (e.key === "ArrowLeft") setOn((on - 1 + tabs.length) % tabs.length);
      }}>
        {tabs.map((t, i) => (
          <button key={t.label} type="button" role="tab" id={`${id}-t${i}`} aria-selected={on === i} aria-controls={`${id}-p${i}`}
            tabIndex={on === i ? 0 : -1} className="tab" onClick={() => setOn(i)}>{t.label}</button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.label} role="tabpanel" id={`${id}-p${i}`} aria-labelledby={`${id}-t${i}`} hidden={on !== i} className="tab-panel">
          {t.content}
        </div>
      ))}
    </div>
  );
}
