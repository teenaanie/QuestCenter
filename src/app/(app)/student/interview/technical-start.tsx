"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startTechnical } from "./technical";

/**
 * Starts a technical interview attempt. The new tab is opened in the click
 * itself, so phone browsers don't block it as a pop-up, and is pointed at NG
 * once the attempt is recorded.
 */
export function TechnicalStart({ left }: { left: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  function onClick() {
    if (!window.confirm(`This uses one of your technical interview attempts (${left} left). Start now?`)) return;
    const tab = window.open("about:blank", "_blank");
    setMessage(null);
    start(async () => {
      const r = await startTechnical();
      if (!r.ok) {
        tab?.close();
        setMessage(r.message);
        return;
      }
      if (tab) {
        tab.opener = null;
        tab.location.href = r.url;
      } else {
        // The browser refused a new tab: go there in this one.
        window.location.href = r.url;
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button type="button" className="btn secondary" onClick={onClick} disabled={pending}>
          {pending ? "Starting…" : "Start the technical interview ↗"}
        </button>
      </div>
      {message && <p className="small" role="alert" style={{ margin: 0, color: "var(--danger, #b42318)" }}>{message}</p>}
    </div>
  );
}
