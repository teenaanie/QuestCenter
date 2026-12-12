import { ActionForm } from "./action-form";
import { FormDialog } from "./form-dialog";
import { addStudentToBatch } from "./batch/[id]/people/actions";

/**
 * "+ Add student" with the batch chosen in the form (for pages that list
 * several batches, like a partner's "Our students"). The batch page has its
 * own copy with the batch fixed.
 */
export function AddStudentAnyBatch({ batches }: { batches: { id: string; name: string }[] }) {
  return (
    <FormDialog label="+ Add student" title="Add a student">
      <ActionForm action={addStudentToBatch} label="Add student" variant="primary">
        <label>Batch <select name="batch" required defaultValue={batches.length === 1 ? batches[0].id : ""}>
          {batches.length > 1 && <option value="" disabled>Choose a batch…</option>}
          {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        <label>Name <input name="name" required maxLength={120} /></label>
        <label>Email (the one they&apos;ll sign in with) <input type="email" name="email" required maxLength={254} /></label>
        <label>Degree (optional) <input name="degree" maxLength={60} placeholder="e.g. BCom" /></label>
        <label>Year (optional) <input name="year" maxLength={20} placeholder="e.g. Final year" /></label>
        <label>English level (optional) <select name="english_level" defaultValue="">
          <option value="">Not assessed yet</option>
          {["A1", "A2", "B1", "B2", "C1"].map((l) => <option key={l} value={l}>{l}</option>)}
        </select></label>
      </ActionForm>
    </FormDialog>
  );
}
