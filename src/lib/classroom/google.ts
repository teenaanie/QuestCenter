import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { classroomEnv } from "@/lib/env";

/**
 * Google sign-in and read-only Classroom API calls (PRD §6.6).
 * Plain fetch against Google's documented REST endpoints; no extra package.
 * Nothing here writes to Classroom.
 */

export const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/classroom.courses.readonly",
  "https://www.googleapis.com/auth/classroom.rosters.readonly",
  // Assignments, and students' hand-ins and marks (Google's two read-only coursework permissions).
  "https://www.googleapis.com/auth/classroom.course-work.readonly",
  "https://www.googleapis.com/auth/classroom.student-submissions.students.readonly",
  "https://www.googleapis.com/auth/classroom.profile.emails",
  // Optional: topics ("modules") and materials. Older connections without them still sync assignments.
  "https://www.googleapis.com/auth/classroom.topics.readonly",
  "https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly",
  // Optional: who joined the batch's Google Meet calls and for how long (online attendance check).
  "https://www.googleapis.com/auth/meetings.space.readonly",
];

const API = "https://classroom.googleapis.com/v1";

const A = "https://www.googleapis.com/auth/";
/** Which needed permissions are missing. Older or broader coursework permissions also count. */
export function missingScopes(grantedText: string): string[] {
  const g = new Set(grantedText.split(" ").filter(Boolean));
  const has = (s: string) => g.has(A + s);
  const coursework = has("classroom.coursework.students.readonly") || has("classroom.coursework.students");
  const missing: string[] = [];
  for (const s of ["classroom.courses.readonly", "classroom.rosters.readonly", "classroom.profile.emails"]) {
    if (!has(s) && !has(s.replace(/\.readonly$/, ""))) missing.push(s);
  }
  if (!coursework) {
    if (!has("classroom.course-work.readonly")) missing.push("classroom.course-work.readonly");
    if (!has("classroom.student-submissions.students.readonly")) missing.push("classroom.student-submissions.students.readonly");
  }
  return missing;
}

export function redirectUri(origin: string) {
  return `${origin}/api/classroom/callback`;
}

// ---- state: ties Google's answer to the batch and person who asked (and expires) ----

function sign(body: string) {
  return createHmac("sha256", classroomEnv().stateSecret).update(body).digest("base64url");
}

export function makeState(batchId: string, profileId: string) {
  const body = Buffer.from(JSON.stringify({ b: batchId, p: profileId, n: randomBytes(12).toString("base64url"), t: Date.now() })).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readState(state: string | null, profileId: string): { batchId: string } | null {
  if (!state) return null;
  const [body, mac] = state.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString()) as { b: string; p: string; t: number };
    if (v.p !== profileId || Date.now() - v.t > 15 * 60_000) return null;
    return { batchId: v.b };
  } catch {
    return null;
  }
}

export function authUrl(origin: string, state: string, loginHint?: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", classroomEnv().clientId);
  u.searchParams.set("redirect_uri", redirectUri(origin));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPES.join(" "));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent select_account");
  u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("state", state);
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}

// ---- tokens ----

type TokenAnswer = { access_token: string; refresh_token?: string; scope?: string; id_token?: string; error?: string; error_description?: string };

async function tokenCall(params: Record<string, string>): Promise<TokenAnswer> {
  const { clientId, clientSecret } = classroomEnv();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    cache: "no-store",
  });
  const j = (await r.json()) as TokenAnswer;
  if (!r.ok || j.error) throw new GoogleError(j.error === "invalid_grant" ? "revoked" : "token", j.error_description ?? j.error ?? `HTTP ${r.status}`);
  return j;
}

export async function exchangeCode(code: string, origin: string) {
  const t = await tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
  const email = await googleEmail(t.access_token);
  return { accessToken: t.access_token, refreshToken: t.refresh_token ?? null, scopes: t.scope ?? "", email };
}

export async function accessTokenFrom(refreshToken: string) {
  return (await tokenCall({ refresh_token: refreshToken, grant_type: "refresh_token" })).access_token;
}

async function googleEmail(accessToken: string) {
  const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!r.ok) throw new GoogleError("token", `userinfo HTTP ${r.status}`);
  const j = (await r.json()) as { email?: string };
  if (!j.email) throw new GoogleError("token", "Google didn't share the account's email.");
  return j.email.toLowerCase();
}

export class GoogleError extends Error {
  constructor(public kind: "revoked" | "token" | "forbidden" | "notfound" | "api", message: string) {
    super(message);
  }
}

// ---- Classroom (read-only) ----

async function get<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (r.ok) return (await r.json()) as T;
  const msg = await r.text().catch(() => "");
  if (r.status === 403) throw new GoogleError("forbidden", msg.slice(0, 300));
  if (r.status === 404) throw new GoogleError("notfound", msg.slice(0, 300));
  throw new GoogleError("api", `HTTP ${r.status} ${msg.slice(0, 200)}`);
}

/** Follows nextPageToken until done (or a safety cap of 50 pages). */
async function all<T>(token: string, path: string, key: string): Promise<T[]> {
  const out: T[] = [];
  let page: string | undefined;
  for (let i = 0; i < 50; i++) {
    const sep = path.includes("?") ? "&" : "?";
    const j = await get<Record<string, unknown>>(token, `${path}${sep}pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
    out.push(...((j[key] as T[] | undefined) ?? []));
    page = j.nextPageToken as string | undefined;
    if (!page) break;
  }
  return out;
}

export type GCourse = { id: string; name: string; section?: string; courseState?: string; alternateLink?: string };
export type GStudent = { userId: string; profile?: { emailAddress?: string; name?: { fullName?: string } } };
export type GDate = { year: number; month: number; day: number };
export type GTime = { hours?: number; minutes?: number };
export type GWork = { id: string; title: string; topicId?: string; workType?: string; dueDate?: GDate; dueTime?: GTime; maxPoints?: number; alternateLink?: string; state?: string };
export type GSubmission = { courseWorkId: string; userId: string; state?: string; late?: boolean; assignedGrade?: number; draftGrade?: number };

export const listCourses = (t: string) => all<GCourse>(t, "/courses?courseStates=ACTIVE&teacherId=me", "courses");
export const getCourse = (t: string, id: string) => get<GCourse>(t, `/courses/${encodeURIComponent(id)}`);
export const listStudents = (t: string, id: string) => all<GStudent>(t, `/courses/${encodeURIComponent(id)}/students`, "students");
export const listTeachers = (t: string, id: string) => all<GStudent>(t, `/courses/${encodeURIComponent(id)}/teachers`, "teachers");
export const listWork = (t: string, id: string) => all<GWork>(t, `/courses/${encodeURIComponent(id)}/courseWork?courseWorkStates=PUBLISHED`, "courseWork");
export const listSubmissions = (t: string, id: string) =>
  all<GSubmission>(t, `/courses/${encodeURIComponent(id)}/courseWork/-/studentSubmissions`, "studentSubmissions");

export type GTopic = { topicId: string; name: string };
export type GMaterialItem = {
  driveFile?: { driveFile?: { title?: string; alternateLink?: string } };
  youtubeVideo?: { title?: string; alternateLink?: string };
  link?: { title?: string; url?: string };
  form?: { title?: string; formUrl?: string };
};
export type GMaterial = { id: string; title?: string; description?: string; topicId?: string; alternateLink?: string; creationTime?: string; materials?: GMaterialItem[] };

export const listTopics = (t: string, id: string) => all<GTopic>(t, `/courses/${encodeURIComponent(id)}/topics`, "topic");
export const listMaterials = (t: string, id: string) =>
  all<GMaterial>(t, `/courses/${encodeURIComponent(id)}/courseWorkMaterials?courseWorkMaterialStates=PUBLISHED`, "courseWorkMaterial");
