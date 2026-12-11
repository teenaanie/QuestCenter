import { ActionForm } from "../action-form";
import { setPlacementReady } from "./actions";

/**
 * Mark or unmark a student as ready for placement (teachers of the batch and
 * founders). Taking the mark off asks for a reason.
 */
export function ReadyToggle({ enrolmentId, ready, name, batchId, suggested }: {
  enrolmentId: string; ready: boolean; name: string; batchId?: string; suggested?: boolean;
}) {
  const hidden: Record<string, string> = { enrolmentId, ready: String(!ready), ...(batchId ? { batch: batchId } : {}) };
  if (!ready) {
    return (
      <ActionForm action={setPlacementReady} hidden={hidden} label={suggested ? "Mark ready (suggested)" : "Mark ready"}
        confirm={`Mark ${name} as ready for placement? They and the placement team will be told.`} />
    );
  }
  return (
    <details>
      <summary className="small">Take mark off</summary>
      <ActionForm action={setPlacementReady} hidden={hidden} label="Take mark off">
        <label className="small">Reason <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Attendance dropped" /></label>
      </ActionForm>
    </details>
  );
}
