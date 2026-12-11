import { FormDialog, ListHead } from "../../form-dialog";
import { UploadDialog } from "../../upload-dialog";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { showPhone } from "@/lib/phone";
import { ActionForm } from "../../action-form";
import { saveStaff } from "../partners/actions";

export const metadata: Metadata = { title: "TQC staff" };
export const instant = false;

const ROLE_LABEL: Record<string, string> = { ops: "Operations", placement: "Placement", super_admin: "Founder" };

/** TQC's own people who aren't teachers: founders, operations and placement. Teachers live under Teachers and each partner. */
export default async function StaffPage() {
  const me = await requireRole("ops", "super_admin");
  const isFounder = me.role === "super_admin";
  const supabase = await createClient();
  const { data: people } = await supabase.from("profile")
    .select("id, full_name, email, role, active, auth_user_id, updated_at").in("role", ["ops", "placement", "super_admin"]).order("role").order("full_name");
  const ids = (people ?? []).map((p) => p.id);
  const { data: det } = ids.length ? await supabase.rpc("staff_details", { p_ids: ids }) : { data: [] };
  const details = new Map(((det ?? []) as { profile_id: string; phone: string | null }[]).map((d) => [d.profile_id, d]));
  const choices = isFounder ? ["placement", "ops", "super_admin"] : ["placement"];

  return (
    <>
      <div>
        <h1>TQC staff</h1>
        <p className="muted">Founders, operations and placement. Add teachers from <a href="/teachers">Teachers</a> or a partner&apos;s page.
          {!isFounder && " Only a founder can add operations staff or founders, or change someone's role."}</p>
      </div>
      <section className="card stack">
        <ListHead title="People">
          <UploadDialog kind="staff" />
          <FormDialog label="+ Add person" title="Add a TQC staff member">
<ActionForm action={saveStaff} label="Add person" variant="primary">
              <label>Name <input name="name" required maxLength={120} /></label>
              <label>Email (the one they&apos;ll sign in with) <input type="email" name="email" required maxLength={254} /></label>
              <label>Mobile (optional) <input name="phone" type="tel" placeholder="98765 43210" /></label>
              <label>Role <select name="role" defaultValue="placement">
                {choices.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select></label>
            </ActionForm>
          </FormDialog>
        </ListHead>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {(people ?? []).map((p) => {
                const canEdit = p.id !== me.profileId && (isFounder || p.role === "placement");
                return (
                  <tr key={p.id}>
                    <td>{p.full_name}<div className="small muted">{p.email}</div></td>
                    <td>{ROLE_LABEL[p.role]}</td>
                    <td className="small">{details.get(p.id)?.phone ? showPhone(details.get(p.id)!.phone) : "—"}</td>
                    <td className="small">{!p.active ? <span className="chip risk">switched off</span> : p.auth_user_id ? "Signed in" : <span className="muted">Not signed in yet</span>}</td>
                    <td>
                      {canEdit && (
                        <FormDialog label="Edit" title="Edit staff member" variant="secondary" small>
                            <ActionForm action={saveStaff} hidden={{ profile: p.id, seen_at: p.updated_at }} label="Save">
                              <label className="small">Name <input name="name" defaultValue={p.full_name} required maxLength={120} /></label>
                              <label className="small">Email <input name="email" type="email" defaultValue={p.email} required maxLength={254} /></label>
                              <label className="small">Mobile <input name="phone" type="tel" defaultValue={showPhone(details.get(p.id)?.phone)} /></label>
                              {isFounder ? (
                                <label className="small">Role <select name="role" defaultValue={p.role}>
                                  {choices.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                                </select></label>
                              ) : <input type="hidden" name="role" value={p.role} />}
                              <label className="small"><input type="checkbox" name="active" defaultChecked={p.active} /> Can sign in</label>
                            </ActionForm>
                          </FormDialog>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
