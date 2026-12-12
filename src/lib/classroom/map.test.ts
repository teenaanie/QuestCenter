import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAt, mapWork, mapSubmission, matchStudents, materialItems } from "./map.ts";

test("due date with and without a time", () => {
  assert.equal(dueAt({ year: 2027, month: 1, day: 15 }, { hours: 10, minutes: 30 }), "2027-01-15T10:30:00.000Z");
  assert.equal(dueAt({ year: 2027, month: 1, day: 15 }), "2027-01-15T23:59:00.000Z");
  assert.equal(dueAt(undefined), null);
});

test("coursework fields are trimmed and checked", () => {
  const w = mapWork({ id: "123456789012", title: "  Excel project 1 ", workType: "ASSIGNMENT", maxPoints: 20, alternateLink: "http://x" });
  assert.equal(w.title, "Excel project 1");
  assert.equal(w.kind, "project");
  assert.equal(w.link, null);
  assert.equal(mapWork({ id: "1", title: "Q", workType: "MULTIPLE_CHOICE_QUESTION" }).kind, "quiz");
  assert.equal(mapWork({ id: "1", title: "x".repeat(300) }).title.length, 200);
});

test("submission states and marks", () => {
  const past = "2026-01-01T00:00:00.000Z", future = "2099-01-01T00:00:00.000Z";
  assert.deepEqual(mapSubmission({ state: "RETURNED", assignedGrade: 18 }, past), { state: "returned", grade: 18, late: false });
  assert.equal(mapSubmission({ state: "TURNED_IN", late: true }, past).state, "turned_in");
  assert.equal(mapSubmission({ state: "TURNED_IN" }, past).grade, null);
  assert.equal(mapSubmission({ state: "CREATED" }, past).state, "missing");
  assert.equal(mapSubmission({ state: "NEW" }, future).state, "assigned");
  assert.equal(mapSubmission({ state: "RECLAIMED_BY_STUDENT" }, null).state, "assigned");
});

test("students matched by email, others need linking", () => {
  const r = matchStudents(
    [{ userId: "g1", email: "Asha@Example.org ", name: "Asha" }, { userId: "g2", email: "other@x.org", name: "Ravi" }, { userId: "g3", email: null, name: "No email" }],
    [{ id: "s1", emails: ["asha@example.org"] }],
  );
  assert.equal(r.matched.get("g1"), "s1");
  assert.equal(r.unmatched.length, 2);
  assert.equal(r.unmatched[0].email, "other@x.org");
});

test("material attachments become https links", () => {
  const r = materialItems([
    { driveFile: { driveFile: { title: "Slides", alternateLink: "https://drive.google.com/x" } } },
    { youtubeVideo: { title: "Video", alternateLink: "https://youtu.be/x" } },
    { link: { url: "javascript:alert(1)" } },
    { form: { title: "Quiz", formUrl: "https://forms.gle/x" } },
  ]);
  assert.deepEqual(r.map((m) => m.kind), ["drive", "video", "form"]);
  assert.equal(mapWork({ id: "1", title: "A", topicId: "t9" }).topic_id, "t9");
});
