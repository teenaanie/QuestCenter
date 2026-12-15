import { FormDialog } from "../form-dialog";
import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatModules, type ModuleInput } from "@/lib/modules";
import { moduleMatches } from "@/lib/module-match";
import { ActionForm } from "../action-form";
import { saveProgramme } from "./actions";

export const metadata: Metadata = { title: "Programmes" };
export const instant = false;

const HELP = "One module per line: Title | hours | topic; topic. Example: Pandas | 12 | DataFrames; grouping; joins";

/** TQC's courses and their modules. Ops and founders edit; a programme used by a running batch can't be retired. */
export default async function Programmes() {
  await requireRole("ops", "super_admin");
  const supabase = await createClient();
  const { data } = await supabase.from("programme").select("id, code, title, hours, modules, active, updated_at, about, website").order("code");
  const rows = data ?? [];
  // Content coverage (FR-CONT-4): what the tutor and plans can draw on, per module.
  const [chunks, videos] = await Promise.all([
    supabase.from("content_chunk").select("programme_id, module_title, source_title, source_kind, source_url").limit(5000),
    supabase.from("batch_resource").select("title, url, batch:batch_id(programme_id, batch_programme(programme_id))").eq("kind", "video").eq("active", true).limit(500),
  ]);
  const transcribed = new Set((chunks.data ?? []).filter((c) => c.source_kind === "video").map((c) => c.source_url));
  function coverage(programmeId: string, moduleTitle: string) {
    const kinds = new Map<string, Set<string>>();
    for (const c of chunks.data ?? []) {
      if (c.programme_id !== programmeId || !c.module_title || !moduleMatches(moduleTitle, c.module_title)) continue;
      if (!kinds.has(c.source_kind)) kinds.set(c.source_kind, new Set());
      kinds.get(c.source_kind)!.add(c.source_title);
    }
    return [...kinds.entries()].map(([k, v]) => `${v.size} ${k}`);
  }
  function videoCoverage(programmeId: string) {
    const list = (videos.data ?? []).filter((v) => {
      const b = Array.isArray(v.batch) ? v.batch[0] : v.batch;
      const bb = b as { programme_id?: string; batch_programme?: { programme_id: string }[] } | null;
      return bb?.programme_id === programmeId || !!bb?.batch_programme?.some((x) => x.programme_id === programmeId);
    });
    const urls = [...new Set(list.map((v) => v.url))];
    return { total: urls.length, done: urls.filter((u) => transcribed.has(u)).length };
  }

  return (
    <>
      <div>
        <div className="list-head"><h1 style={{ margin: 0 }}>Programmes</h1><FormDialog label="+ Add programme" title="Add a programme"><ActionForm action={saveProgramme} label="Add programme" variant="primary">
          <label>Code <input name="code" required maxLength={20} placeholder="e.g. TQDA-02" /></label>
          <label>Title <input name="title" required maxLength={120} /></label>
          <label>Hours <input name="hours" type="number" min={1} max={2000} required /></label>
          <label>Modules <textarea name="modules" rows={6} required placeholder={HELP} /></label>
          <label>About the course (optional, shown to students) <textarea name="about" rows={3} maxLength={1500} /></label>
          <label>Course web page (optional) <input name="website" inputMode="url" maxLength={300} placeholder="https://" /></label>
        </ActionForm></FormDialog></div>
        <p className="muted">The courses TQC runs. Batches, learning plans and the tutor all follow these module lists.</p>
      </div>
      {rows.map((p) => (
        <section key={p.id} id={`programme-${p.code}`} className="card stack">
          <h2 style={{ margin: 0 }}>{p.code} · {p.title} {!p.active && <span className="chip">Retired</span>}</h2>
          <p className="small muted" style={{ margin: 0 }}>{p.hours} hours · {(p.modules as ModuleInput[]).length} modules
            {p.website && <> · <a href={p.website} target="_blank" rel="noopener noreferrer">Course page ↗</a></>}</p>
          {p.about && <p className="small" style={{ margin: 0, whiteSpace: "pre-line" }}>{p.about}</p>}
          <ol className="small" style={{ margin: 0 }}>
            {(p.modules as ModuleInput[]).map((m, i) => {
              const cov = coverage(p.id, m.title);
              return (
                <li key={i}>
                  {m.title}{m.hours ? ` (${m.hours} h)` : ""}
                  {" · "}
                  {cov.length ? <span className="muted">tutor material: {cov.join(", ")}</span> : <span className="chip warn">No TQC material yet</span>}
                </li>
              );
            })}
          </ol>
          {(() => {
            const v = videoCoverage(p.id);
            return (
              <p className="small" style={{ margin: 0 }}>
                <strong>Video transcripts:</strong>{" "}
                {v.total === 0 ? "no videos linked to this programme's batches yet." : `${v.done} of ${v.total} videos have a transcript the tutor can use.`}
              </p>
            );
          })()}
          <div><FormDialog label="Edit" title={`Edit ${p.code}`} variant="secondary" small><ActionForm action={saveProgramme} hidden={{ id: p.id, seen_at: p.updated_at }} label="Save" resetOnSuccess={false}>
              <label>Code <input name="code" defaultValue={p.code} required maxLength={20} /></label>
              <label>Title <input name="title" defaultValue={p.title} required maxLength={120} /></label>
              <label>Hours <input name="hours" type="number" min={1} max={2000} defaultValue={p.hours ?? ""} required /></label>
              <label>Modules <textarea name="modules" rows={8} defaultValue={formatModules(p.modules as ModuleInput[])} required /></label>
              <p className="small muted" style={{ margin: 0 }}>{HELP}</p>
              <label>About the course (optional, shown to students) <textarea name="about" rows={3} maxLength={1500} defaultValue={p.about ?? ""} /></label>
              <label>Course web page (optional) <input name="website" inputMode="url" maxLength={300} placeholder="https://" defaultValue={p.website ?? ""} /></label>
              <label>Status <select name="active" defaultValue={p.active ? "1" : "0"}>
                <option value="1">In use</option>
                <option value="0">Retired (no new batches)</option>
              </select></label>
            </ActionForm></FormDialog></div>
        </section>
      ))}
    </>
  );
}
