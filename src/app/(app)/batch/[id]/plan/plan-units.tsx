import type { PlanUnitView } from "@/lib/plans";
import type { Material } from "@/lib/materials";
import type { UnitState } from "@/lib/schedule";
import { ActionForm } from "../../../action-form";
import { updateUnit, setProgress } from "./actions";
import { fmt } from "./fmt";

const STATE: Record<UnitState, { label: string; chip: string }> = {
  done: { label: "Done", chip: "ok" },
  in_progress: { label: "In progress", chip: "" },
  current: { label: "Now", chip: "" },
  overdue: { label: "Overdue", chip: "risk" },
  upcoming: { label: "Upcoming", chip: "warn" },
};

/**
 * The list of plan units with their dates.
 * mode "edit": teachers can change each unit. mode "student": the student can mark progress.
 */
export function PlanUnits({
  units,
  cadence,
  mode,
  materials,
}: {
  materials?: Map<string, Material[]>;
  units: PlanUnitView[];
  cadence: "weekly" | "monthly";
  mode: "edit" | "view" | "student";
}) {
  const unitWord = cadence === "weekly" ? "Week" : "Month";
  return (
    <ol className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 10 }}>
      {units.map((u) => {
        const s = STATE[u.state];
        const isNow = u.state === "current" || u.state === "in_progress";
        return (
          <li key={u.id} className={`card stack${isNow ? " accent" : ""}`} style={{ gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <div className="small muted">
                  {unitWord} {u.seq} · {fmt(u.slot.startsOn, false)} to {fmt(u.slot.endsOn)}
                  {u.slot.pausedDays > 0 && ` · includes a ${u.slot.pausedDays}-day break`}
                </div>
                <h3 style={{ margin: "2px 0" }}>{u.title}</h3>
                {u.moduleTitle && <div className="small muted">{u.moduleTitle}</div>}
              </div>
              {mode !== "edit" && <span className={`chip ${s.chip}`}>{isNow && u.state === "current" ? `This ${cadence === "weekly" ? "week" : "month"}` : s.label}</span>}
            </div>
            {u.changeNote && <p className="small" style={{ margin: 0 }}><strong>Changed for this student:</strong> {u.changeNote}</p>}
            {u.topics.length > 0 && <p className="small" style={{ margin: 0 }}><strong>Topics:</strong> {u.topics.join(" · ")}</p>}
            {u.outcomes.length > 0 && (
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {u.outcomes.map((o) => <li key={o}>{o}</li>)}
              </ul>
            )}
            {u.tips && <p className="small muted" style={{ margin: 0 }}>Tip: {u.tips}</p>}
            {mode !== "edit" && u.moduleTitle && (materials?.get(u.moduleTitle)?.length ?? 0) > 0 && (
              <details className="small">
                <summary>TQC material for this {unitWord.toLowerCase()} ({materials!.get(u.moduleTitle)!.length})</summary>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {materials!.get(u.moduleTitle)!.map((m) => (
                    <li key={`${m.kind}-${m.title}`}>
                      {m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer">{m.title}</a> : m.title}
                      <span className="muted"> · {m.kind}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {mode === "edit" && (
              <details>
                <summary className="small">Edit this {unitWord.toLowerCase()}</summary>
                <ActionForm action={updateUnit} hidden={{ unitId: u.id }} label="Save changes" pendingLabel="Saving…">
                  <label htmlFor={`t-${u.id}`}>Title</label>
                  <input id={`t-${u.id}`} name="title" defaultValue={u.title} maxLength={160} required />
                  <label htmlFor={`tp-${u.id}`}>Topics (one per line)</label>
                  <textarea id={`tp-${u.id}`} name="topics" rows={3} defaultValue={u.topics.join("\n")} />
                  <label htmlFor={`o-${u.id}`}>Outcomes (one per line)</label>
                  <textarea id={`o-${u.id}`} name="outcomes" rows={3} defaultValue={u.outcomes.join("\n")} />
                  <label htmlFor={`tip-${u.id}`}>Tip for students</label>
                  <textarea id={`tip-${u.id}`} name="tips" rows={2} maxLength={1000} defaultValue={u.tips ?? ""} />
                </ActionForm>
              </details>
            )}

            {mode === "student" && u.state !== "upcoming" && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {u.state !== "done" && (
                  <ActionForm action={setProgress} hidden={{ unitId: u.id, status: "done" }} label="Mark done" variant="primary" pendingLabel="Saving…" />
                )}
                {u.state !== "done" && u.state !== "in_progress" && (
                  <ActionForm action={setProgress} hidden={{ unitId: u.id, status: "in_progress" }} label="I've started" pendingLabel="Saving…" />
                )}
                {u.state === "done" && (
                  <ActionForm action={setProgress} hidden={{ unitId: u.id, status: "clear" }} label="Undo" pendingLabel="Saving…" />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
