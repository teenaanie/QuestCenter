import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFrom, getCourse, listStudents, listSubmissions, listWork, listCourses, GoogleError } from "./google";
import { mapSubmission, mapWork, matchStudents } from "./map";

/**
 * Copies one batch's Google Classroom class into Mera Safar (read-only):
 * roster → match by email, coursework → coursework rows, submissions →
 * submission rows. Runs with the service key; callers check permission first.
 */

type Admin = ReturnType<typeof createAdminClient>;

async function tokenFor(db: Admin, profileId: string) {
  const { data, error } = await db.rpc("classroom_get_grant", { p_profile: profileId });
  if (error) throw new Error(error.message);
  const g = (data as { google_email: string; refresh_token: string }[] | null)?.[0];
  if (!g) throw new GoogleError("revoked", "The Google account isn't connected any more.");
  return { token: await accessTokenFrom(g.refresh_token), email: g.google_email };
}

/** The classes the connected Google account teaches, for choosing one. */
export async function coursesForBatch(batchId: string) {
  const db = createAdminClient();
  const { data: link } = await db.from("classroom_sync").select("connected_by").eq("batch_id", batchId).maybeSingle();
  if (!link) return [];
  const { token } = await tokenFor(db, link.connected_by);
  return (await listCourses(token)).map((c) => ({ id: c.id, name: c.section ? `${c.name} (${c.section})` : c.name }));
}

export type SyncResult = { ok: boolean; message: string; counts?: Record<string, number> };

function friendly(e: unknown): string {
  if (e instanceof GoogleError) {
    if (e.kind === "revoked") return "Google access has ended or was removed. Connect the Google account again.";
    if (e.kind === "forbidden") return "Google refused: the connected account may not be a teacher of this class, or the college's Google admin hasn't allowed the app.";
    if (e.kind === "notfound") return "That class wasn't found. It may have been archived or deleted in Classroom.";
    return `Google Classroom didn't answer properly (${e.message.slice(0, 120)}). Try again later.`;
  }
  return `The sync stopped: ${(e as Error)?.message?.slice(0, 160) ?? "unknown error"}.`;
}

export async function syncBatch(batchId: string): Promise<SyncResult> {
  const db = createAdminClient();
  const { data: link } = await db.from("classroom_sync").select("connected_by, course_id").eq("batch_id", batchId).maybeSingle();
  if (!link) return { ok: false, message: "This batch isn't connected to Google Classroom." };
  if (!link.course_id) return { ok: false, message: "Choose which Classroom class belongs to this batch first." };

  try {
    const { token } = await tokenFor(db, link.connected_by);
    const courseId = link.course_id as string;
    const [course, gStudents, gWork, gSubs] = await Promise.all([
      getCourse(token, courseId), listStudents(token, courseId), listWork(token, courseId), listSubmissions(token, courseId),
    ]);

    // Batch students (active or finished) and their sign-in emails.
    const { data: enr } = await db.from("enrolment").select("student_id, profile:student_id(email)").eq("batch_id", batchId).in("status", ["active", "completed"]);
    const ids = (enr ?? []).map((e) => e.student_id as string);
    const { data: extra } = ids.length ? await db.from("profile_email").select("profile_id, email").in("profile_id", ids) : { data: [] };
    const batch = (enr ?? []).map((e) => ({
      id: e.student_id as string,
      emails: [((e.profile as unknown as { email: string } | null)?.email ?? ""), ...(extra ?? []).filter((x) => x.profile_id === e.student_id).map((x) => x.email as string)].filter(Boolean),
    }));
    const { matched, unmatched } = matchStudents(
      gStudents.map((s) => ({ userId: s.userId, email: s.profile?.emailAddress ?? null, name: s.profile?.name?.fullName ?? null })),
      batch,
    );

    // Coursework.
    const rows = gWork.map((w) => ({ ...mapWork(w), batch_id: batchId, source: "classroom", synced_at: new Date().toISOString() }));
    const workIds = new Map<string, { id: string; due: string | null }>();
    if (rows.length) {
      const { data: saved, error } = await db.from("coursework").upsert(rows, { onConflict: "batch_id,source,external_id" }).select("id, external_id, due_at");
      if (error) throw new Error(error.message);
      for (const s of saved ?? []) workIds.set(s.external_id as string, { id: s.id as string, due: s.due_at as string | null });
    }

    // Submissions of matched students only.
    const subs = gSubs.flatMap((s) => {
      const w = workIds.get(s.courseWorkId);
      const student = matched.get(s.userId);
      if (!w || !student) return [];
      return [{ coursework_id: w.id, student_id: student, ...mapSubmission(s, w.due), updated_at: new Date().toISOString() }];
    });
    for (let i = 0; i < subs.length; i += 500) {
      const { error } = await db.from("submission").upsert(subs.slice(i, i + 500), { onConflict: "coursework_id,student_id" });
      if (error) throw new Error(error.message);
    }

    // Real data replaces the demo assignments for this batch.
    if (rows.length) await db.from("coursework").delete().eq("batch_id", batchId).eq("source", "sample");

    await db.from("classroom_unmatched").delete().eq("batch_id", batchId);
    if (unmatched.length) {
      await db.from("classroom_unmatched").upsert(unmatched.slice(0, 500).map((u) => ({ batch_id: batchId, email: u.email.slice(0, 254), name: u.name?.slice(0, 200) ?? null })));
    }

    const counts = { students: gStudents.length, matched: matched.size, unmatched: unmatched.length, assignments: rows.length, submissions: subs.length };
    const message = `Synced ${rows.length} assignment${rows.length === 1 ? "" : "s"} and ${subs.length} submission${subs.length === 1 ? "" : "s"}. ${matched.size} of ${gStudents.length} Classroom students matched.`;
    await db.from("classroom_sync").update({
      course_name: course.name?.slice(0, 200) ?? null, last_synced_at: new Date().toISOString(), last_status: "ok",
      last_message: message.slice(0, 500), counts, updated_at: new Date().toISOString(),
    }).eq("batch_id", batchId);
    await db.from("audit_event").insert({ action: "classroom_sync", entity: "batch", entity_id: batchId, after: counts }).then(() => undefined, () => undefined);
    return { ok: true, message, counts };
  } catch (e) {
    const message = friendly(e);
    await db.from("classroom_sync").update({ last_synced_at: new Date().toISOString(), last_status: "error", last_message: message.slice(0, 500), updated_at: new Date().toISOString() }).eq("batch_id", batchId);
    return { ok: false, message };
  }
}

/** The daily run: every connected batch with a class chosen. */
export async function syncAll() {
  const db = createAdminClient();
  const { data } = await db.from("classroom_sync").select("batch_id").not("course_id", "is", null);
  const results: { batch: string; ok: boolean }[] = [];
  for (const r of data ?? []) {
    const res = await syncBatch(r.batch_id as string);
    results.push({ batch: r.batch_id as string, ok: res.ok });
  }
  return results;
}
