import { ActionForm } from "../action-form";
import { formatDate } from "@/lib/data";
import { STAGES, type PlacementInterview } from "@/lib/tracking";
import { logPlacementInterview, updatePlacementStage } from "./actions";

const TONE: Record<string, string> = { offer: "ok", joined: "ok", not_selected: "risk", next_round: "warn" };

/**
 * Real company interviews: a table with a stage changer, and a form to add one.
 * Pass `students` to let staff choose whose interview it is; leave it out on
 * the student's own page.
 */
export function InterviewLog({ rows, students, showStudent = false, canEdit = true }: {
  rows: PlacementInterview[];
  students?: { id: string; name: string }[];
  showStudent?: boolean;
  canEdit?: boolean;
}) {
  return (
    <div className="stack">
      {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No job interviews recorded yet.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{showStudent && <th>Student</th>}<th>Company</th><th>Role</th><th>Date</th><th>Stage</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {showStudent && <td>{r.studentName}</td>}
                  <td>{r.company}{r.notes && <div className="small muted">{r.notes}</div>}</td>
                  <td className="small">{r.roleTitle ?? "–"}</td>
                  <td className="small">{formatDate(r.heldOn)}</td>
                  <td>
                    <span className={`chip ${TONE[r.stage] ?? ""}`}>{STAGES[r.stage]}</span>
                    {canEdit && (
                      <details>
                        <summary className="small">Change</summary>
                        <ActionForm action={updatePlacementStage} hidden={{ id: r.id }} label="Save">
                          <select name="stage" defaultValue={r.stage} aria-label="Stage">
                            {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        </ActionForm>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <details>
          <summary>Add a job interview</summary>
          <div style={{ paddingTop: 10, maxWidth: 460 }}>
            <ActionForm action={logPlacementInterview} label="Add" variant="primary">
              {students && (
                <label>Student <select name="student" required defaultValue="">
                  <option value="" disabled>Choose…</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select></label>
              )}
              <label>Company <input name="company" required maxLength={120} /></label>
              <label>Role (optional) <input name="role_title" maxLength={120} placeholder="e.g. Junior data analyst" /></label>
              <label>Date <input type="date" name="held_on" required /></label>
              <label>Stage <select name="stage" defaultValue="interviewed">
                {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
              <label>Notes (optional) <textarea name="notes" rows={2} maxLength={1000} placeholder="What went well, what to prepare next time" /></label>
            </ActionForm>
          </div>
        </details>
      )}
    </div>
  );
}
