/**
 * Turns Classroom answers into TheQuestConnect's coursework and submission rows.
 * Pure functions (no network), so they are unit-tested on their own.
 */

type GDate = { year: number; month: number; day: number };
type GTime = { hours?: number; minutes?: number };

/** Classroom gives due dates in UTC; with no time, the end of that day (23:59 UTC). */
export function dueAt(d?: GDate, t?: GTime): string | null {
  if (!d?.year || !d.month || !d.day) return null;
  const hasTime = t && (t.hours !== undefined || t.minutes !== undefined);
  const date = new Date(Date.UTC(d.year, d.month - 1, d.day, hasTime ? t!.hours ?? 0 : 23, hasTime ? t!.minutes ?? 0 : 59));
  return date.toISOString();
}

export function workKind(workType?: string): "assignment" | "quiz" {
  return workType === "SHORT_ANSWER_QUESTION" || workType === "MULTIPLE_CHOICE_QUESTION" ? "quiz" : "assignment";
}

export type WorkRow = { external_id: string; topic_id: string | null; title: string; kind: "assignment" | "quiz" | "project"; due_at: string | null; max_points: number | null; link: string | null };

export function mapWork(w: { id: string; title: string; topicId?: string; workType?: string; dueDate?: GDate; dueTime?: GTime; maxPoints?: number; alternateLink?: string }): WorkRow {
  const title = (w.title || "Untitled").trim().slice(0, 200) || "Untitled";
  return {
    external_id: String(w.id).slice(0, 40),
    topic_id: w.topicId ? String(w.topicId).slice(0, 40) : null,
    title,
    kind: /\bproject\b/i.test(title) ? "project" : workKind(w.workType),
    due_at: dueAt(w.dueDate, w.dueTime),
    max_points: w.maxPoints && w.maxPoints > 0 ? w.maxPoints : null,
    link: w.alternateLink?.startsWith("https://") ? w.alternateLink : null,
  };
}

export type SubmissionState = "assigned" | "turned_in" | "returned" | "missing";

/**
 * Classroom's states → ours. NEW/CREATED/RECLAIMED mean not handed in: that is
 * "missing" once the due time has passed, otherwise "assigned".
 * A mark counts only once the teacher has returned it (assignedGrade).
 */
export function mapSubmission(s: { state?: string; late?: boolean; assignedGrade?: number }, due: string | null, now = new Date()) {
  let state: SubmissionState;
  if (s.state === "RETURNED") state = "returned";
  else if (s.state === "TURNED_IN") state = "turned_in";
  else state = due && new Date(due) < now ? "missing" : "assigned";
  const grade = typeof s.assignedGrade === "number" && s.assignedGrade >= 0 ? s.assignedGrade : null;
  return { state, grade, late: Boolean(s.late) };
}

/**
 * Matches Classroom students to the batch's students by email (case and
 * spaces ignored). Unmatched Classroom students go on the "needs linking" list.
 */
export function matchStudents(
  classroom: { userId: string; email: string | null; name: string | null }[],
  batch: { id: string; emails: string[] }[],
) {
  const byEmail = new Map<string, string>();
  for (const b of batch) for (const e of b.emails) byEmail.set(e.trim().toLowerCase(), b.id);
  const matched = new Map<string, string>();
  const unmatched: { email: string; name: string | null }[] = [];
  for (const c of classroom) {
    const e = c.email?.trim().toLowerCase();
    const id = e ? byEmail.get(e) : undefined;
    if (id) matched.set(c.userId, id);
    else unmatched.push({ email: e || `(no email shared) ${c.userId}`, name: c.name });
  }
  return { matched, unmatched };
}

export type MaterialLink = { kind: "drive" | "video" | "link" | "form"; title: string; url: string };

/** A Classroom material's attachments → plain https links with a kind and a title. */
export function materialItems(items?: {
  driveFile?: { driveFile?: { title?: string; alternateLink?: string } };
  youtubeVideo?: { title?: string; alternateLink?: string };
  link?: { title?: string; url?: string };
  form?: { title?: string; formUrl?: string };
}[]): MaterialLink[] {
  const out: MaterialLink[] = [];
  for (const m of items ?? []) {
    const pick: [MaterialLink["kind"], string | undefined, string | undefined] | null =
      m.driveFile?.driveFile ? ["drive", m.driveFile.driveFile.title, m.driveFile.driveFile.alternateLink]
      : m.youtubeVideo ? ["video", m.youtubeVideo.title, m.youtubeVideo.alternateLink]
      : m.link ? ["link", m.link.title, m.link.url]
      : m.form ? ["form", m.form.title, m.form.formUrl]
      : null;
    if (!pick || !pick[2]?.startsWith("https://")) continue;
    out.push({ kind: pick[0], title: (pick[1] || pick[2]).slice(0, 200), url: pick[2].slice(0, 1000) });
  }
  return out.slice(0, 30);
}
