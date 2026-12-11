import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatModules, type ModuleInput } from "@/lib/modules";
import { ActionForm } from "../action-form";
import { saveProgramme } from "./actions";

export const metadata: Metadata = { title: "Programmes" };
export const instant = false;

const HELP = "One module per line: Title | hours | topic; topic. Example: Pandas | 12 | DataFrames; grouping; joins";

/** TQC's courses and their modules. Ops and founders edit; a programme used by a running batch can't be retired. */
export default async function Programmes() {
  await requireRole("ops", "super_admin");
  const supabase = await createClient();
  const { data } = await supabase.from("programme").select("id, code, title, hours, modules, active").order("code");
  const rows = data ?? [];

  return (
    <>
      <div>
        <h1>Programmes</h1>
        <p className="muted">The courses TQC runs. Batches, learning plans and the tutor all follow these module lists.</p>
      </div>
      {rows.map((p) => (
        <section key={p.id} className="card stack">
          <h2 style={{ margin: 0 }}>{p.code} · {p.title} {!p.active && <span className="chip">Retired</span>}</h2>
          <p className="small muted" style={{ margin: 0 }}>{p.hours} hours · {(p.modules as ModuleInput[]).length} modules</p>
          <ol className="small" style={{ margin: 0 }}>
            {(p.modules as ModuleInput[]).map((m, i) => <li key={i}>{m.title}{m.hours ? ` (${m.hours} h)` : ""}</li>)}
          </ol>
          <details>
            <summary className="small">Edit</summary>
            <ActionForm action={saveProgramme} hidden={{ id: p.id }} label="Save" resetOnSuccess={false}>
              <label>Code <input name="code" defaultValue={p.code} required maxLength={20} /></label>
              <label>Title <input name="title" defaultValue={p.title} required maxLength={120} /></label>
              <label>Hours <input name="hours" type="number" min={1} max={2000} defaultValue={p.hours ?? ""} required /></label>
              <label>Modules <textarea name="modules" rows={8} defaultValue={formatModules(p.modules as ModuleInput[])} required /></label>
              <p className="small muted" style={{ margin: 0 }}>{HELP}</p>
              <label>Status <select name="active" defaultValue={p.active ? "1" : "0"}>
                <option value="1">In use</option>
                <option value="0">Retired (no new batches)</option>
              </select></label>
            </ActionForm>
          </details>
        </section>
      ))}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Add a programme</h2>
        <ActionForm action={saveProgramme} label="Add programme" variant="primary">
          <label>Code <input name="code" required maxLength={20} placeholder="e.g. TQDA-02" /></label>
          <label>Title <input name="title" required maxLength={120} /></label>
          <label>Hours <input name="hours" type="number" min={1} max={2000} required /></label>
          <label>Modules <textarea name="modules" rows={6} required placeholder={HELP} /></label>
        </ActionForm>
      </section>
    </>
  );
}
