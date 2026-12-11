"use client";
import { useActionState } from "react";
import { setPlacementReady, type ToggleResult } from "./actions";

export function ReadyToggle({ enrolmentId, ready, name }: { enrolmentId: string; ready: boolean; name: string }) {
  const [state, action, pending] = useActionState<ToggleResult | null, FormData>(setPlacementReady, null);
  return (
    <form action={action}>
      <input type="hidden" name="enrolmentId" value={enrolmentId} />
      <input type="hidden" name="ready" value={String(!ready)} />
      <button className="btn secondary" type="submit" disabled={pending} aria-label={`${ready ? "Unmark" : "Mark"} ${name} as ready`}>
        {pending ? "Saving…" : ready ? "Unmark" : "Mark ready"}
      </button>
      {state && !state.ok && <p className="small" role="alert" style={{ color: "var(--red-700)", margin: "4px 0 0" }}>{state.message}</p>}
    </form>
  );
}
