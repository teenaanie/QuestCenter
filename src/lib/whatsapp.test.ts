import { test } from "node:test";
import assert from "node:assert/strict";
import { reminderText, shortDay, waLink } from "./whatsapp.ts";

test("shortDay names the weekday", () => {
  assert.equal(shortDay("2026-12-15"), "Tue, 15 Dec");
});

test("a student reminder has the class time and both links", () => {
  const t = reminderText({
    firstName: "Asha", batchName: "Panaah DA", sender: "Ravi",
    next: { date: "2026-12-14", start: "10:00:00", end: "12:00:00", online: true },
    onlineUrl: "https://meet.google.com/abc-defg-hij", classroomUrl: "https://classroom.google.com/c/X",
  });
  assert.equal(t, [
    "Hi Asha,",
    "Reminder: your Panaah DA class is on Mon, 14 Dec, 10:00–12:00 (online).",
    "Join the online class: https://meet.google.com/abc-defg-hij",
    "Google Classroom: https://classroom.google.com/c/X",
    "See you there!",
    "– Ravi, The Quest Center",
  ].join("\n"));
});

test("a group reminder with no class time or links still reads well", () => {
  const t = reminderText({ batchName: "Panaah DA", sender: "Ravi" });
  assert.match(t, /^Hi everyone,\nReminder about your Panaah DA class\.\nSee you there!/);
});

test("waLink: Indian numbers get the country code; no number lets WhatsApp ask", () => {
  assert.equal(waLink("+919876543210", "hi there"), "https://wa.me/919876543210?text=hi%20there");
  assert.equal(waLink("9876543210", "a&b"), "https://wa.me/919876543210?text=a%26b");
  assert.equal(waLink(null, "x"), "https://wa.me/?text=x");
});
