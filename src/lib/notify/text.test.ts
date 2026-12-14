import { test } from "node:test";
import assert from "node:assert/strict";
import { alertEmail, assignmentWhatsApp, canEmail, EMAIL_KINDS } from "./text.ts";

test("canEmail accepts real addresses", () => {
  assert.equal(canEmail("student@gmail.com"), true);
  assert.equal(canEmail("teacher@thequestcenter.org"), true);
});

test("canEmail skips test and sample addresses", () => {
  assert.equal(canEmail("founder@demo.questconnect.example"), false);
  assert.equal(canEmail("student01@example.org"), false);
  assert.equal(canEmail(""), false);
  assert.equal(canEmail(null), false);
  assert.equal(canEmail("not an email"), false);
});

test("alertEmail links to the page and escapes text", () => {
  const m = alertEmail({ title: "Due tomorrow: <Résumé> & cover", body: "Due Tue 15 Dec.", link: "/student#cw-1" }, "https://thequestconnect.vercel.app");
  assert.equal(m.subject, "Due tomorrow: <Résumé> & cover");
  assert.ok(m.html.includes("&lt;Résumé&gt; &amp; cover"));
  assert.ok(!m.html.includes("<Résumé>"));
  assert.ok(m.html.includes('href="https://thequestconnect.vercel.app/student#cw-1"'));
  assert.ok(m.text.includes("https://thequestconnect.vercel.app/student#cw-1"));
  assert.ok(m.text.includes("switch email off"));
});

test("alertEmail works without a body or link", () => {
  const m = alertEmail({ title: "Hello", body: null, link: null }, "https://thequestconnect.vercel.app");
  assert.ok(m.html.includes('href="https://thequestconnect.vercel.app"'));
});

test("assignmentWhatsApp names the assignment and due date", () => {
  const t = assignmentWhatsApp({ title: "CV draft", dueAt: "2099-01-05T12:30:00Z", batchName: "Panaah B1", sender: "Asha" });
  assert.ok(t.includes('"CV draft" is due'));
  assert.ok(t.includes("– Asha, Panaah B1, The Quest Center"));
});

test("assignmentWhatsApp says overdue for past dates and handles no date", () => {
  assert.ok(assignmentWhatsApp({ title: "X", dueAt: "2000-01-01T00:00:00Z", batchName: "B", sender: "A" }).includes("was due"));
  assert.ok(assignmentWhatsApp({ title: "X", dueAt: null, batchName: "B", sender: "A" }).includes('please hand in "X"'));
});

test("only reminder kinds are emailed", () => {
  assert.equal(EMAIL_KINDS.has("class_reminder"), true);
  assert.equal(EMAIL_KINDS.has("weekly_report"), false);
});
