import { FormDialog } from "../form-dialog";
import { ActionForm } from "../action-form";
import { formatDate } from "@/lib/data";
import { STAGES, OFFER_STAGES, type PlacementInterview } from "@/lib/tracking";
import { confirmPlacement, logPlacementInterview, updatePlacementStage } from "./actions";
import { SalaryInput } from "./salary-input";
import { SearchPicker } from "../search-picker";

const TONE: Record<string, string> = { offer: "ok", placed: "ok", not_selected: "risk", offer_withdrawn: "risk", left_job: "warn", declined: "warn", next_round: "warn" };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}/month`;

function OfferFields({ salary, joiningOn }: { salary?: number | null; joiningOn?: string | null }) {
  return (
    <>
      <label className="small">Monthly salary in ₹ (for an offer or placement)
        <SalaryInput defaultValue={salary} />
      </label>
      <label className="small">Joining date (optional) <input name="joining_on" type="date" defaultValue={joiningOn ?? ""} /></label>
    </>
  );
}

/**
 * Real company interviews: a table with a stage changer, and a form to add one.
 * Pass `students` to let staff choose whose interview it is; leave it out on
 * the student's own page. `canConfirm` is for placement, ops and founders.
 */
/** "+ Add job interview": put it on a heading line, or let InterviewLog show it. */
export function AddJobInterview({ students, fixedStudent }: { students?: { id: string; name: string; detail?: string }[]; fixedStudent?: string }) {
  return (
    <FormDialog label="+ Add job interview" title="Add a job interview">
<ActionForm action={logPlacementInterview} label="Add" variant="primary" hidden={fixedStudent ? { student: fixedStudent } : {}}>
              {students && !fixedStudent && (
                <SearchPicker name="student" label="Student" required placeholder="Type part of the name or email"
                  options={students.map((s) => ({ id: s.id, label: s.name, detail: s.detail }))} />
              )}
              <label>Company <input name="company" required maxLength={120} /></label>
              <label>Role (optional) <input name="role_title" maxLength={120} placeholder="e.g. Junior data analyst" /></label>
              <label>Date <input type="date" name="held_on" required /></label>
              <label>Stage <select name="stage" defaultValue="interviewed">
                {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
              <OfferFields />
              <label>Notes (optional) <textarea name="notes" rows={2} maxLength={1000} placeholder="What went well, what to prepare next time" /></label>
            </ActionForm>
          </FormDialog>
  );
}

export function InterviewLog({ rows, students, showStudent = false, linkStudents = true, canEdit = true, canConfirm = false, fixedStudent, hideAdd = false }: {
  rows: PlacementInterview[];
  students?: { id: string; name: string; detail?: string }[];
  showStudent?: boolean;
  /** Link names to the placement student page (placement, ops, teachers). */
  linkStudents?: boolean;
  canEdit?: boolean;
  canConfirm?: boolean;
  /** Staff adding for one student (the student detail page). */
  fixedStudent?: string;
  /** The page shows "+ Add job interview" on its own heading line. */
  hideAdd?: boolean;
}) {
  return (
    <div className="stack">
      {canEdit && !hideAdd && (
        <div className="list-head-actions" style={{ justifyContent: "flex-end" }}>
          <AddJobInterview students={students} fixedStudent={fixedStudent} />
        </div>
      )}
      {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No job interviews recorded yet.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{showStudent && <th>Student</th>}<th>Company</th><th>Role</th><th>Date</th><th>Stage</th><th>Offer</th>{(canEdit || canConfirm) && <th><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {showStudent && <td>{linkStudents ? <a href={`/placement/student/${r.studentId}`}>{r.studentName}</a> : r.studentName}</td>}
                  <td>{r.company}{r.notes && <div className="small muted">{r.notes}</div>}</td>
                  <td className="small">{r.roleTitle ?? "–"}</td>
                  <td className="small">{formatDate(r.heldOn)}</td>
                  <td><span className={`chip ${TONE[r.stage] ?? ""}`}>{STAGES[r.stage] ?? r.stage}</span></td>
                  <td className="small">
                    {OFFER_STAGES.has(r.stage) ? (
                      <>
                        {r.salary != null && <div>{rupees(r.salary)}</div>}
                        {r.joiningOn && <div className="muted">joins {formatDate(r.joiningOn)}</div>}
                        <span className={`chip ${r.confirmed ? "ok" : "warn"}`}>{r.confirmed ? "Confirmed" : "Not confirmed yet"}</span>
                      </>
                    ) : <span className="muted">–</span>}
                  </td>
                  {(canEdit || canConfirm) && (
                    <td>
                      {canConfirm && OFFER_STAGES.has(r.stage) && (
                        <ActionForm action={confirmPlacement} hidden={{ id: r.id, on: r.confirmed ? "0" : "1", student: r.studentId }}
                          label={r.confirmed ? "Unconfirm" : "Confirm"} />
                      )}
                      {canEdit && (
                        <FormDialog label="Change" title={`Change: ${r.company}`} variant="secondary" small>
                          <ActionForm action={updatePlacementStage} hidden={{ id: r.id }} label="Save" resetOnSuccess={false}>
                            <select name="stage" defaultValue={r.stage} aria-label="Stage">
                              {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                            <OfferFields salary={r.salary} joiningOn={r.joiningOn} />
                          </ActionForm>
                        </FormDialog>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
