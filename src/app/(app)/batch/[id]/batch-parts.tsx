import { formatDate } from "@/lib/data";
import { daysBetween, describeSlots } from "@/lib/schedule";
import { RESOURCE_ICON, RESOURCE_LABEL, type BatchDetail } from "@/lib/batch";
import { ActionForm } from "../../action-form";
import { postAnnouncement, removeResource, saveResource } from "./actions";

/** Shared pieces of the batch home page and the student's "My batch" page. */

export function ClassroomButton({ url, block }: { url: string | null; block?: boolean }) {
  if (!url) return null;
  return (
    <a className={`btn primary${block ? " block" : ""}`} href={url} target="_blank" rel="noopener noreferrer"
      style={{ fontSize: "1.05rem" }}>
      Open Google Classroom ↗
    </a>
  );
}

/** "Runs 5 Jan 2027 – 14 Jul 2027 (planned 30 Jun 2027; +2 weeks for holidays)" */
export function RunsLine({ b }: { b: BatchDetail }) {
  const extra = daysBetween(b.plannedEndsOn, b.endsOn);
  const weeks = Math.round(extra / 7);
  return (
    <span>
      Runs {formatDate(b.startsOn)} – {formatDate(b.endsOn)}
      {extra > 0 && (
        <span className="muted"> (planned {formatDate(b.plannedEndsOn)}; +{weeks >= 1 ? `${weeks} week${weeks === 1 ? "" : "s"}` : `${extra} day${extra === 1 ? "" : "s"}`} for holidays)</span>
      )}
    </span>
  );
}

export function ScheduleFacts({ b, nextDates }: { b: BatchDetail; nextDates: string[] }) {
  return (
    <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
      <li><RunsLine b={b} /></li>
      <li>Classes: {b.slots.length ? describeSlots(b.slots) : <span className="muted">timetable not set yet</span>}</li>
      {nextDates.length > 0 && <li>Next classes: {nextDates.map((d) => formatDate(d)).join(" · ")}</li>}
      <li>
        Teacher{b.teachers.length === 1 ? "" : "s"}:{" "}
        {b.teachers.length
          ? b.teachers.map((t, i) => <span key={t.id}>{i > 0 && ", "}{t.name}{t.isLead && b.teachers.length > 1 ? " (lead)" : ""}</span>)
          : <span className="muted">not assigned yet</span>}
      </li>
    </ul>
  );
}

export function ContentList({ b, editable }: { b: BatchDetail; editable: boolean }) {
  return (
    <section className="card stack">
      <h2>Batch content</h2>
      {b.resources.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {editable ? "No links yet. Add the slides folder, videos or anything else the batch needs." : "Your teacher hasn't added any links yet."}
        </p>
      ) : (
        <ul className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 8 }}>
          {b.resources.map((r) => (
            <li key={r.id}>
              <span aria-hidden="true">{RESOURCE_ICON[r.kind]} </span>
              <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
              <span className="small muted"> · {r.kind === "classroom" ? "Classroom" : RESOURCE_LABEL[r.kind]}</span>
              {editable && (
                <details style={{ marginTop: 4 }}>
                  <summary className="small">Edit or remove</summary>
                  <div className="stack" style={{ gap: 8, paddingTop: 6, maxWidth: 460 }}>
                    <ResourceFields batchId={b.id} resource={r} />
                    <ActionForm action={removeResource} hidden={{ batch: b.id, resource: r.id }} label="Remove link"
                      confirm={`Remove "${r.title}" from the batch content?`} />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <details>
          <summary>Add a link</summary>
          <div style={{ maxWidth: 460, paddingTop: 8 }}><ResourceFields batchId={b.id} /></div>
        </details>
      )}
    </section>
  );
}

function ResourceFields({ batchId, resource }: { batchId: string; resource?: { id: string; kind: string; title: string; url: string } }) {
  return (
    <ActionForm action={saveResource} hidden={{ batch: batchId, resource: resource?.id ?? "" }}
      label={resource ? "Save link" : "Add link"} variant={resource ? "secondary" : "primary"}>
      <label>Title <input name="title" required maxLength={120} defaultValue={resource?.title} placeholder="e.g. Week 1 slides" /></label>
      <label>Link (starts https://) <input type="url" name="url" required maxLength={500} pattern="https://.+" defaultValue={resource?.url} /></label>
      <label>Kind <select name="kind" defaultValue={resource?.kind === "classroom" ? "other" : resource?.kind ?? "drive"}>
        {Object.entries(RESOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>
    </ActionForm>
  );
}

export function Announcements({ b, canPost }: { b: BatchDetail; canPost: boolean }) {
  return (
    <section className="card stack">
      <h2>Announcements</h2>
      {canPost && (
        <details>
          <summary>Post an announcement</summary>
          <div style={{ maxWidth: 520, paddingTop: 8 }}>
            <ActionForm action={postAnnouncement} hidden={{ batch: b.id }} label="Post to the batch" variant="primary">
              <label>Title <input name="title" required minLength={3} maxLength={120} placeholder="e.g. No class on Friday" /></label>
              <label>Message (optional) <textarea name="body" rows={3} maxLength={600} /></label>
              <span className="small muted">Every student in the batch gets an alert.</span>
            </ActionForm>
          </div>
        </details>
      )}
      {b.announcements.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No announcements yet.</p>
      ) : (
        <ul className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 10 }}>
          {b.announcements.map((a) => (
            <li key={a.id} style={{ borderLeft: "3px solid var(--teal-200)", paddingLeft: 10 }}>
              <strong>{a.title}</strong>
              {a.body && <div className="small" style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>}
              <div className="small muted">
                {new Date(a.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                {a.postedBy && ` · ${a.postedBy}`}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
