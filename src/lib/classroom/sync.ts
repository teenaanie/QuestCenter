import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFrom, getCourse, listStudents, listTeachers, listSubmissions, listWork, listCourses, listTopics, listMaterials, GoogleError } from "./google";
import { mapSubmission, mapWork, matchStudents, materialItems } from "./map";

/**
 * Copies one batch's Google Classroom class into QuestConnect (read-only):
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

    // Topics ("modules") and materials. Optional: a connection made before these
    // permissions existed still syncs everything else, with a note.
    let modulesNote = "";
    let topicCount = 0, materialCount = 0;
    try {
      const [topics, materials] = await Promise.all([listTopics(token, courseId), listMaterials(token, courseId)]);
      const now = new Date().toISOString();
      const tRows = topics.map((t, i) => ({ batch_id: batchId, external_id: String(t.topicId).slice(0, 40), name: (t.name || "Untitled").slice(0, 200), position: i }));
      await db.from("classroom_topic").delete().eq("batch_id", batchId);
      if (tRows.length) {
        const { error } = await db.from("classroom_topic").insert(tRows);
        if (error) throw new Error(error.message);
      }
      const mRows = materials.map((m) => ({
        batch_id: batchId, external_id: String(m.id).slice(0, 40), title: (m.title || "Untitled").trim().slice(0, 200) || "Untitled",
        description: m.description?.slice(0, 2000) ?? null, topic_id: m.topicId ? String(m.topicId).slice(0, 40) : null,
        link: m.alternateLink?.startsWith("https://") ? m.alternateLink : null, items: materialItems(m.materials),
        created_at: m.creationTime ?? null, synced_at: now,
      }));
      if (mRows.length) {
        const { error } = await db.from("classroom_material").upsert(mRows, { onConflict: "batch_id,external_id" });
        if (error) throw new Error(error.message);
      }
      const keep = mRows.map((m) => m.external_id);
      const old = await db.from("classroom_material").select("external_id").eq("batch_id", batchId);
      const gone = (old.data ?? []).map((r) => r.external_id as string).filter((e) => !keep.includes(e));
      if (gone.length) await db.from("classroom_material").delete().eq("batch_id", batchId).in("external_id", gone);
      topicCount = tRows.length; materialCount = mRows.length;
    } catch (e) {
      if (e instanceof GoogleError && e.kind === "forbidden") modulesNote = " Topics and materials need one more Google permission: disconnect and connect again to add it.";
      else throw e;
    }

    // Real data replaces the demo assignments for this batch.
    if (rows.length) await db.from("coursework").delete().eq("batch_id", batchId).eq("source", "sample");

    // The class's teachers and co-teachers, so the Classroom page can offer to add them (0040).
    // Optional: a failure here never stops the sync.
    try {
      const gTeachers = await listTeachers(token, courseId);
      const tRows = gTeachers
        .map((t) => ({ email: (t.profile?.emailAddress ?? "").trim().toLowerCase(), name: t.profile?.name?.fullName ?? null }))
        .filter((t) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t.email));
      await db.from("classroom_teacher").delete().eq("batch_id", batchId);
      if (tRows.length) {
        await db.from("classroom_teacher").upsert(tRows.slice(0, 50).map((t) => ({ batch_id: batchId, email: t.email.slice(0, 254), name: t.name?.slice(0, 200) ?? null })));
      }
    } catch { /* keep the last list */ }

    await db.from("classroom_unmatched").delete().eq("batch_id", batchId);
    if (unmatched.length) {
      await db.from("classroom_unmatched").upsert(unmatched.slice(0, 500).map((u) => ({ batch_id: batchId, email: u.email.slice(0, 254), name: u.name?.slice(0, 200) ?? null })));
    }

    const counts = { students: gStudents.length, matched: matched.size, unmatched: unmatched.length, assignments: rows.length, submissions: subs.length, topics: topicCount, materials: materialCount };
    const message = `Synced ${rows.length} assignment${rows.length === 1 ? "" : "s"}, ${subs.length} submission${subs.length === 1 ? "" : "s"}, ${topicCount} topic${topicCount === 1 ? "" : "s"} and ${materialCount} material${materialCount === 1 ? "" : "s"}. ${matched.size} of ${gStudents.length} Classroom students matched.${modulesNote}`;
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
