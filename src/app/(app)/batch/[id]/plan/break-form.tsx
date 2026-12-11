"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { addBreak, type BreakPreview } from "./actions";
import { fmt } from "./fmt";

/** Add a holiday or exam break: first shows what will move, then saves on confirm. */
export function BreakForm({
  batchId,
  allowOrg,
  students,
  fixedStudentId,
}: {
  batchId: string;
  allowOrg: boolean;
  students?: { id: string; name: string }[];
  fixedStudentId?: string;
}) {
  const [state, run, pending] = useActionState<BreakPreview | null, FormData>(addBreak, null);
  const [scope, setScope] = useState(fixedStudentId ? "student" : "batch");

  const previewing = state?.ok && state.preview;
  const v = state?.values;
  // A new key after each preview remounts the inputs with the values just typed,
  // because React clears a form after its action runs.
  const formKey = v ? JSON.stringify(v) + (previewing ? "p" : "") : "new";
  const ref = useRef<HTMLFormElement>(null);
  // Once the break is saved (not just previewed), tell a surrounding dialog to close.
  useEffect(() => {
    if (state?.ok && !state.preview && state.message && !state.message.startsWith("No plan yet")) {
      ref.current?.dispatchEvent(new CustomEvent("action-done", { bubbles: true, detail: state.message }));
    }
  }, [state]);

  return (
    <form ref={ref} key={formKey} action={run} className="stack" style={{ gap: 10 }}>
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="confirm" value={previewing ? "1" : "0"} />
      {fixedStudentId && <input type="hidden" name="studentId" value={fixedStudentId} />}
      <div className="grid cols-2">
        <div>
          <label htmlFor="label">Name</label>
          <input id="label" name="label" placeholder="e.g. Diwali, semester exams" maxLength={80} required defaultValue={v?.label} />
        </div>
        <div>
          <label htmlFor="kind">Type</label>
          <select id="kind" name="kind" defaultValue={v?.kind ?? "holiday"}>
            <option value="holiday">Holiday</option>
            <option value="exam">Exams</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div>
          <label htmlFor="starts_on">From</label>
          <input id="starts_on" name="starts_on" type="date" required defaultValue={v?.starts_on} />
        </div>
        <div>
          <label htmlFor="ends_on">To (inclusive)</label>
          <input id="ends_on" name="ends_on" type="date" required defaultValue={v?.ends_on} />
        </div>
        {!fixedStudentId && (
          <div>
            <label htmlFor="scope">Applies to</label>
            <select id="scope" name="scope" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="batch">This batch</option>
              {allowOrg && <option value="organisation">The whole organisation</option>}
              {allowOrg && <option value="tqc">Every TQC batch (national holiday)</option>}
              {students && students.length > 0 && <option value="student">One student</option>}
            </select>
          </div>
        )}
        {fixedStudentId && <input type="hidden" name="scope" value="student" />}
        {!fixedStudentId && scope === "student" && students && (
          <div>
            <label htmlFor="studentId">Student</label>
            <select id="studentId" name="studentId" required defaultValue={v?.studentId}>
              {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
      </div>

      {previewing && state.preview && (
        <p className="notice info" role="status" style={{ margin: 0 }}>
          {state.preview.moved === 0
            ? "No plan units move."
            : `${state.preview.moved} unit${state.preview.moved > 1 ? "s" : ""} will move${state.preview.first ? `, starting with “${state.preview.first}”` : ""}. The plan will end on ${fmt(state.preview.endAfter)} instead of ${fmt(state.preview.endBefore)}.`}
        </p>
      )}
      {state?.message && (
        <p className={`notice ${state.ok ? "info" : "error"}`} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>{state.message}</p>
      )}
      <div>
        <button className={`btn ${previewing ? "primary" : "secondary"}`} type="submit" disabled={pending}>
          {pending ? "Checking…" : previewing ? "Confirm and add break" : "Preview what moves"}
        </button>
      </div>
    </form>
  );
}
