import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { classroomEnv } from "@/lib/env";
import { accessTokenFrom, GoogleError } from "@/lib/classroom/google";
import { suggestRegister, type MeetPerson, type SuggestedMark } from "@/lib/meet-summary";

/**
 * Online attendance check (PRD D55): reads who joined a batch's Google Meet
 * call on a date, read-only, with the Google account that connected the
 * batch's Classroom (or the person asking, if they connected one). Google
 * only shares calls that account organised or joined.
 */

const MEET = "https://meet.googleapis.com/v2";

export function meetCode(url: string | null | undefined): string | null {
  const m = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#]|$)/i.exec(url ?? "");
  return m ? m[1].toLowerCase() : null;
}

async function get<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${MEET}${path}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (r.ok) return (await r.json()) as T;
  const msg = await r.text().catch(() => "");
  if (r.status === 401 || r.status === 403) throw new GoogleError("forbidden", msg.slice(0, 300));
  if (r.status === 404) throw new GoogleError("notfound", msg.slice(0, 300));
  throw new GoogleError("api", `HTTP ${r.status} ${msg.slice(0, 200)}`);
}

async function all<T>(token: string, path: string, key: string): Promise<T[]> {
  const out: T[] = [];
  let page = "";
  for (let i = 0; i < 10; i++) {
    const sep = path.includes("?") ? "&" : "?";
    const j = await get<Record<string, unknown>>(token, `${path}${sep}pageSize=250${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
    out.push(...((j[key] as T[] | undefined) ?? []));
    page = (j.nextPageToken as string | undefined) ?? "";
    if (!page) break;
  }
  return out;
}

type Record_ = { name: string; startTime: string; endTime?: string };
type Participant = {
  name: string;
  signedinUser?: { user?: string; displayName?: string };
  anonymousUser?: { displayName?: string };
  phoneUser?: { displayName?: string };
};
type Session = { startTime: string; endTime?: string };

export type MeetCheck =
  | { ok: true; calls: { start: string; end: string | null }[]; marks: SuggestedMark[]; unmatched: { name: string; kind: string; minutes: number }[]; account: string }
  | { ok: false; reason: "no-link" | "not-meet" | "not-set-up" | "not-connected" | "no-permission" | "no-call" | "google"; detail?: string };

/** IST date (YYYY-MM-DD) of an instant. */
const istDate = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);

export async function checkMeet(opts: { batchId: string; onlineUrl: string | null; date: string; minMinutes: number; askerId: string }): Promise<MeetCheck> {
  if (!opts.onlineUrl) return { ok: false, reason: "no-link" };
  const code = meetCode(opts.onlineUrl);
  if (!code) return { ok: false, reason: "not-meet" };

  if (!classroomEnv().ready) return { ok: false, reason: "not-set-up" };
  const db = createAdminClient();
  const sync = await db.from("classroom_sync").select("connected_by").eq("batch_id", opts.batchId).maybeSingle();
  let grant: { google_email: string; refresh_token: string } | undefined;
  for (const who of [opts.askerId, sync.data?.connected_by as string | undefined]) {
    if (!who || grant) continue;
    const g = await db.rpc("classroom_get_grant", { p_profile: who });
    grant = (g.data as { google_email: string; refresh_token: string }[] | null)?.[0];
  }
  if (!grant) return { ok: false, reason: "not-connected" };

  try {
    const token = await accessTokenFrom(grant.refresh_token);
    const filter = encodeURIComponent(`space.meeting_code = "${code}"`);
    const records = (await all<Record_>(token, `/conferenceRecords?filter=${filter}`, "conferenceRecords"))
      .filter((r) => istDate(r.startTime) === opts.date);
    if (records.length === 0) return { ok: false, reason: "no-call" };

    const people: MeetPerson[] = [];
    let callEnd = "";
    for (const rec of records) {
      const end = rec.endTime ?? new Date().toISOString();
      if (end > callEnd) callEnd = end;
      for (const p of await all<Participant>(token, `/${rec.name}/participants`, "participants")) {
        const sessions = await all<Session>(token, `/${p.name}/participantSessions`, "participantSessions");
        const user = p.signedinUser?.user ?? null;
        people.push({
          name: p.signedinUser?.displayName ?? p.anonymousUser?.displayName ?? p.phoneUser?.displayName ?? "Unknown",
          googleId: user ? user.replace(/^users\//, "") : null,
          kind: p.signedinUser ? "signed-in" : p.phoneUser ? "phone" : "anonymous",
          sessions: sessions.map((s) => ({ start: s.startTime, end: s.endTime ?? null })),
        });
      }
    }
    const roster = await db.rpc("batch_google_ids", { p_batch: opts.batchId });
    const students = ((roster.data ?? []) as { profile_id: string; full_name: string; google_id: string | null }[])
      .map((s) => ({ profileId: s.profile_id, name: s.full_name, googleId: s.google_id }));
    const { marks, unmatched } = suggestRegister(people, students, opts.minMinutes, callEnd);
    return { ok: true, calls: records.map((r) => ({ start: r.startTime, end: r.endTime ?? null })), marks, unmatched, account: grant.google_email };
  } catch (e) {
    if (e instanceof GoogleError && e.kind === "forbidden") return { ok: false, reason: "no-permission", detail: e.message };
    if (e instanceof GoogleError && e.kind === "revoked") return { ok: false, reason: "not-connected" };
    return { ok: false, reason: "google", detail: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }
}
