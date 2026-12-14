import { test } from "node:test";
import assert from "node:assert/strict";
import { minutesIn, suggestRegister } from "./meet-summary.ts";

const END = "2026-12-14T06:30:00Z";

test("minutes add up rejoins, and an open session runs to the end of the call", () => {
  assert.equal(minutesIn({ name: "A", googleId: "1", kind: "signed-in", sessions: [
    { start: "2026-12-14T04:30:00Z", end: "2026-12-14T05:00:00Z" },
    { start: "2026-12-14T05:10:00Z", end: null },
  ] }, END), 30 + 80);
});

test("students match by Google account first, then by exact name; the rest are listed", () => {
  const people = [
    { name: "Asha K", googleId: "g1", kind: "signed-in" as const, sessions: [{ start: "2026-12-14T04:30:00Z", end: "2026-12-14T05:30:00Z" }] },
    { name: "ravi  sharma", googleId: null, kind: "anonymous" as const, sessions: [{ start: "2026-12-14T04:30:00Z", end: "2026-12-14T04:40:00Z" }] },
    { name: "Unknown Phone", googleId: null, kind: "phone" as const, sessions: [{ start: "2026-12-14T04:30:00Z", end: "2026-12-14T06:30:00Z" }] },
  ];
  const students = [
    { profileId: "s1", name: "Asha Kumari", googleId: "g1" },
    { profileId: "s2", name: "Ravi Sharma", googleId: null },
    { profileId: "s3", name: "Meena", googleId: "g9" },
  ];
  const r = suggestRegister(people, students, 30, END);
  assert.deepEqual(r.marks, [
    { profileId: "s1", name: "Asha Kumari", minutes: 60, matchedBy: "google", status: "present" },
    { profileId: "s2", name: "Ravi Sharma", minutes: 10, matchedBy: "name", status: "absent" },
    { profileId: "s3", name: "Meena", minutes: 0, matchedBy: null, status: "absent" },
  ]);
  assert.deepEqual(r.unmatched, [{ name: "Unknown Phone", kind: "phone", minutes: 120 }]);
});
