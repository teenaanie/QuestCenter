import { ActionForm } from "./action-form";
import { FormDialog } from "./form-dialog";
import { SearchPicker, type PickOption } from "./search-picker";
import { recordTechnical } from "./interview/actions";

/**
 * "+ Add technical result": until NG sends results automatically, staff type in
 * the date, score, result and a note (paste what happened in the interview).
 * Pass `student` for one student's page, or `students` to choose from a list.
 */
export function AddTechnicalResult({ student, name, students }: { student?: string; name?: string; students?: PickOption[] }) {
  return (
    <FormDialog label="+ Add technical result" title={name ? `Technical result for ${name}` : "Add a technical result"}>
      <ActionForm action={recordTechnical} hidden={student ? { student } : {}} label="Save result" variant="primary">
        {!student && students && <SearchPicker name="student" label="Student" options={students} required />}
        <label className="small">Date of the interview <input name="taken_on" type="date" required /></label>
        <label className="small">Score (0–100) <input name="percent" type="number" min={0} max={100} required /></label>
        <label className="small">Result (optional) <input name="band" maxLength={60} placeholder="e.g. Cleared, Needs practice, Level 2" /></label>
        <label className="small">What happened (optional)
          <textarea name="notes" rows={8} maxLength={20000} placeholder="Paste the interviewer's notes or feedback here." />
        </label>
      </ActionForm>
    </FormDialog>
  );
}
