import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "./action-form";
import { FormDialog } from "./form-dialog";
import { grantAttempt } from "./interview/actions";

/**
 * One student's English interview attempts, with "Grant one more attempt" for
 * the people allowed to (teachers of the student, ops, founders, placement;
 * the database checks). Extra attempts are per student, never for everyone.
 */
export async function InterviewAttempts({ studentId, name, canGrant }: { studentId: string; name: string; canGrant: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("interview_allowance", { p_student: studentId, p_kind: "english" });
  const a = (data as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 };
  return (
    <section className="card stack" aria-labelledby="attempts">
      <div className="list-head">
        <h2 id="attempts" style={{ margin: 0 }}>English interview attempts</h2>
        {canGrant && (
          <div className="list-head-actions">
            <FormDialog label="Grant one more attempt" title={`One more English attempt for ${name}`} variant="secondary">
              <ActionForm action={grantAttempt} hidden={{ student: studentId, kind: "english" }} label="Grant attempt" variant="primary">
                <label className="small">Reason (the student sees this)
                  <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Was unwell during attempt 2" />
                </label>
              </ActionForm>
            </FormDialog>
          </div>
        )}
      </div>
      <p style={{ margin: 0 }}>{a.used} of {a.allowed} attempts used{a.allowed > 2 ? ` (${a.allowed - 2} extra granted)` : ""}.</p>
    </section>
  );
}
