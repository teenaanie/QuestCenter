import { PagedList } from "../../paged";
import { FoldCard } from "../../fold-card";
import { FormDialog } from "../../form-dialog";
import { formatDate } from "@/lib/data";
import { daysBetween, describeSlots } from "@/lib/schedule";
import { RESOURCE_ICON, RESOURCE_LABEL, type BatchDetail } from "@/lib/batch";
import { ActionForm } from "../../action-form";
import { editAnnouncement, postAnnouncement, removeAnnouncement, removeResource, saveResource, setOnlineLink } from "./actions";

/** Shared pieces of the batch home page and the student's "My batch" page. */

export function ClassroomButton({ url, block, compact }: { url: string | null; block?: boolean; compact?: boolean }) {
  if (!url) return null;
  return (
    <a className={`btn primary${block ? " block" : ""}`} href={url} target="_blank" rel="noopener noreferrer"
      style={compact ? undefined : { fontSize: "1.05rem" }}>
      Open Google Classroom ↗
    </a>
  );
}

/** Big "Join online class" button (Google Meet or another call link). */
export function OnlineClassButton({ url, block, compact }: { url: string | null; block?: boolean; compact?: boolean }) {
  if (!url) return null;
  return (
    <a className={`btn primary${block ? " block" : ""}`} href={url} target="_blank" rel="noopener noreferrer" style={compact ? undefined : { fontSize: "1.05rem" }}>
      Join online class ↗
    </a>
  );
}

/** Opens WhatsApp with a ready-written reminder; the sender checks it and presses send. */
export function WhatsAppButton({ href, label, small }: { href: string; label: string; small?: boolean }) {
  return (
    <a className={`btn secondary${small ? " small-btn" : ""}`} href={href} target="_blank" rel="noopener noreferrer"
      aria-label={label} title={label}>
      <span aria-hidden="true">💬</span>{small ? "" : " WhatsApp reminder"}
    </a>
  );
}

/** Set or change the batch's online class link. */
export function OnlineLinkDialog({ b }: { b: BatchDetail }) {
  return (
    <FormDialog label={b.onlineUrl ? "Change online class link" : "+ Online class link"} title="Online class link" variant="secondary">
      <ActionForm action={setOnlineLink} hidden={{ batch: b.id }} label="Save link" pendingLabel="Saving…">
        <label className="small">Google Meet (or other) link
          <input name="online_url" type="url" maxLength={300} defaultValue={b.onlineUrl ?? ""} placeholder="https://meet.google.com/abc-defg-hij" />
        </label>
        <p className="small muted" style={{ margin: 0 }}>Students see a Join button and get an alert when it changes. Leave it empty to remove it. Mark which class times are online when you edit the batch.</p>
      </ActionForm>
    </FormDialog>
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
      {(b.location || b.locationMapsLink) && (
        <li>Where: {b.location ?? "class location"}{b.locationMapsLink && <> · <a className="maps-link" href={b.locationMapsLink} target="_blank" rel="noopener noreferrer">Open in Maps ↗</a></>}</li>
      )}
      <li>
        Teacher{b.teachers.length === 1 ? "" : "s"}:{" "}
        {b.teachers.length
          ? b.teachers.map((t, i) => <span key={t.id}>{i > 0 && ", "}{t.name}{t.isLead && b.teachers.length > 1 ? " (lead)" : ""}</span>)
          : <span className="muted">not assigned yet</span>}
      </li>
    </ul>
  );
}

/** A programme's About text and web page, for the batch page and My batch. */
export function ProgrammeAbout({ p }: { p: { about: string | null; website: string | null } }) {
  if (!p.about && !p.website) return null;
  return (
    <>
      {p.about && <p className="programme-about" style={{ margin: 0, whiteSpace: "pre-line" }}>{p.about}</p>}
      {p.website && <p className="small" style={{ margin: 0 }}><a href={p.website} target="_blank" rel="noopener noreferrer">Course page ↗</a></p>}
    </>
  );
}

export function ContentList({ b, editable }: { b: BatchDetail; editable: boolean }) {
  return (
    <FoldCard id="batch-content" title="Batch content" count={b.resources.length}
      actions={editable ? <FormDialog label="+ Add link" title="Add a link to the batch content"><ResourceFields batchId={b.id} /></FormDialog> : undefined}>
      <p className="small muted" style={{ margin: 0 }}>
        {editable
          ? "Links students need beyond the programme and Google Classroom: slides folders, YouTube videos, reading or practice sites. Students see them on My batch."
          : "Links from your teacher: slides, videos and other material for this batch."}
      </p>
      {b.resources.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {editable ? "No links yet. Add the slides folder, videos or anything else the batch needs." : "Your teacher hasn't added any links yet."}
        </p>
      ) : (
        <PagedList className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 8 }} items={b.resources.map((r) => (
            <li key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span>
                <span aria-hidden="true">{RESOURCE_ICON[r.kind]} </span>
                <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
                <span className="small muted"> · {r.kind === "classroom" ? "Classroom" : RESOURCE_LABEL[r.kind]}</span>
              </span>
              {editable && (
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <FormDialog label="Edit" title={`Edit "${r.title}"`} variant="secondary" small>
                    <ResourceFields batchId={b.id} resource={r} />
                  </FormDialog>
                  {r.kind === "classroom" ? (
                    <span className="small muted" title="Change or clear it under Edit batch details">Set in batch details</span>
                  ) : (
                    <FormDialog label="Remove" title={`Remove "${r.title}"?`} variant="secondary" small>
                      <p style={{ margin: 0 }}>Students will no longer see this link. You can add it again later.</p>
                      <ActionForm action={removeResource} hidden={{ batch: b.id, resource: r.id }} label="Remove link" />
                    </FormDialog>
                  )}
                </span>
              )}
            </li>
          ))} />
      )}
      {b.resources.length > 0 && !b.resources.some((r) => r.kind === "video") && (
        <p className="muted small" style={{ margin: 0 }}>
          {editable ? "No videos yet. To show a YouTube video to students, use + Add link and choose Video." : "No videos have been added for this batch yet."}
        </p>
      )}
    </FoldCard>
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
    <FoldCard id="announcements" title="Announcements" count={b.announcements.length}
      actions={<>
        {canPost && (
          <FormDialog label="+ Post announcement" title="Post an announcement">
            <ActionForm action={postAnnouncement} hidden={{ batch: b.id }} label="Post to the batch" variant="primary">
              <label>Title <input name="title" required minLength={3} maxLength={120} placeholder="e.g. No class on Friday" /></label>
              <label>Message (optional) <textarea name="body" rows={3} maxLength={600} /></label>
              <span className="small muted">Every student in the batch gets an alert.</span>
            </ActionForm>
          </FormDialog>
        )}
      </>}>
      {b.announcements.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No announcements yet.</p>
      ) : (
        <PagedList className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: "none", gap: 10 }} items={b.announcements.map((a) => (
            <li key={a.id} style={{ borderLeft: "3px solid var(--teal-200)", paddingLeft: 10, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
              <div>
                <strong>{a.title}</strong>
                {a.body && <div className="small" style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>}
                <div className="small muted">
                  {new Date(a.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                  {a.postedBy && ` · ${a.postedBy}`}
                  {a.editedAt && " · edited"}
                </div>
              </div>
              {canPost && (
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <FormDialog label="Edit" title="Edit announcement" variant="secondary" small>
                    <ActionForm action={editAnnouncement} hidden={{ batch: b.id, announcement: a.id }} label="Save announcement" variant="primary" resetOnSuccess={false}>
                      <label>Title <input name="title" required minLength={3} maxLength={120} defaultValue={a.title} /></label>
                      <label>Message (optional) <textarea name="body" rows={3} maxLength={600} defaultValue={a.body ?? ""} /></label>
                      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                        <input type="checkbox" name="notify" style={{ width: "auto" }} /> Alert students again about this change
                      </label>
                      <span className="small muted">Students see the new text on My batch. Leave the box unticked for small fixes like a typo.</span>
                    </ActionForm>
                  </FormDialog>
                  <FormDialog label="Remove" title="Remove this announcement?" variant="secondary" small>
                    <p style={{ margin: 0 }}>&ldquo;{a.title}&rdquo; disappears from the batch page and My batch. Alerts students already got stay in their alerts list.</p>
                    <ActionForm action={removeAnnouncement} hidden={{ batch: b.id, announcement: a.id }} label="Remove announcement" />
                  </FormDialog>
                </span>
              )}
            </li>
          ))} />
      )}
    </FoldCard>
  );
}
