/**
 * Turns a Google Meet call's participant list into a suggested register
 * (PRD D55). Pure, so it's unit-tested; src/lib/meet.ts fetches the data.
 * Students are matched by the Google account they sign in to QuestConnect
 * with, and only then, carefully, by exact name.
 */

export type MeetPerson = {
  name: string;
  googleId: string | null;               // null for anonymous and phone participants
  kind: "signed-in" | "anonymous" | "phone";
  sessions: { start: string; end: string | null }[];
};
export type BatchStudent = { profileId: string; name: string; googleId: string | null };
export type SuggestedMark = {
  profileId: string;
  name: string;
  minutes: number;
  status: "present" | "absent";
  matchedBy: "google" | "name" | null;    // null: not seen in the call
};

export function minutesIn(p: MeetPerson, callEnd: string) {
  let ms = 0;
  for (const s of p.sessions) {
    const a = Date.parse(s.start);
    const b = Date.parse(s.end ?? callEnd);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) ms += b - a;
  }
  return Math.round(ms / 60_000);
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function suggestRegister(people: MeetPerson[], students: BatchStudent[], minMinutes: number, callEnd: string) {
  const byGoogle = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const p of people) {
    const m = minutesIn(p, callEnd);
    if (p.googleId) byGoogle.set(p.googleId, (byGoogle.get(p.googleId) ?? 0) + m);
    byName.set(norm(p.name), (byName.get(norm(p.name)) ?? 0) + m);
  }
  const used = new Set<string>();
  const marks: SuggestedMark[] = students.map((s) => {
    let minutes = 0; let matchedBy: SuggestedMark["matchedBy"] = null;
    if (s.googleId && byGoogle.has(s.googleId)) { minutes = byGoogle.get(s.googleId)!; matchedBy = "google"; used.add(`g:${s.googleId}`); }
    else if (byName.has(norm(s.name))) { minutes = byName.get(norm(s.name))!; matchedBy = "name"; used.add(`n:${norm(s.name)}`); }
    return { profileId: s.profileId, name: s.name, minutes, matchedBy, status: minutes >= minMinutes ? "present" : "absent" };
  });
  const unmatched = people
    .filter((p) => !(p.googleId && used.has(`g:${p.googleId}`)) && !used.has(`n:${norm(p.name)}`))
    .map((p) => ({ name: p.name, kind: p.kind, minutes: minutesIn(p, callEnd) }));
  return { marks, unmatched };
}
