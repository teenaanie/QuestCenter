import { test } from "node:test";
import assert from "node:assert/strict";
import { pickMonth, shiftMonth, lastDay, daysOf, classDaysOf, canEditDay, calendarWeeks, csvCell, csvBody, csvFilename } from "./month.ts";

test("pickMonth reads ?month or falls back to today's month", () => {
  assert.equal(pickMonth("2026-11", "2026-12-12"), "2026-11");
  assert.equal(pickMonth("2026-13", "2026-12-12"), "2026-12");
  assert.equal(pickMonth(undefined, "2026-12-12"), "2026-12");
});

test("shiftMonth crosses years", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.equal(shiftMonth("2026-03", -14), "2025-01");
});

test("month length and leap years", () => {
  assert.equal(lastDay("2028-02"), "2028-02-29");
  assert.equal(daysOf("2026-02").length, 28);
});

test("class days: timetable days without a register, plus registers, skipping breaks and the future", () => {
  const days = classDaysOf("2026-12", {
    slots: [{ weekday: 1, start_time: "10:00", end_time: "12:00" }], // Mondays
    breaks: [{ starts_on: "2026-12-14", ends_on: "2026-12-14" }],
    taken: ["2026-12-02"], startsOn: "2026-12-01", endsOn: "2027-02-28", today: "2026-12-22",
  });
  assert.deepEqual(days, [
    { date: "2026-12-02", taken: true },
    { date: "2026-12-07", taken: false },
    { date: "2026-12-21", taken: false },
  ]);
});

test("teachers edit up to 7 days back; staff any time", () => {
  assert.equal(canEditDay("2026-12-05", "2026-12-12", false), true);
  assert.equal(canEditDay("2026-12-04", "2026-12-12", false), false);
  assert.equal(canEditDay("2025-01-01", "2026-12-12", true), true);
});

test("calendar weeks start on Monday", () => {
  const w = calendarWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
  assert.equal(w[0][0], null);
  assert.equal(w[0][1], "2026-12-01");
  assert.ok(w.every((row) => row.length === 7));
});

test("CSV cells are quoted and formulas neutralised", () => {
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(csvCell("-5"), `"'-5"`);
  assert.ok(csvBody([["a"]]).startsWith("﻿"));
  assert.equal(csvFilename("attendance", "Panaah Data 2026-27", "2026-12"), "attendance-Panaah-Data-2026-27-2026-12.csv");
});

test("monthlyAttendance counts each month's classes, students and attendance %", async () => {
  const { monthlyAttendance, monthsBetween } = await import("./month.ts");
  const months = monthsBetween("2026-11", "2027-01");
  assert.deepEqual(months, ["2026-11", "2026-12", "2027-01"]);
  const stats = monthlyAttendance([
    { held_on: "2026-11-03", marks: [{ student_id: "a", status: "present" }, { student_id: "b", status: "absent" }] },
    { held_on: "2026-11-10", marks: [{ student_id: "a", status: "late" }, { student_id: "b", status: "excused" }] },
    { held_on: "2027-01-05", marks: [{ student_id: "c", status: "absent" }] },
    { held_on: "2025-01-05", marks: [{ student_id: "z", status: "present" }] },
  ], months);
  assert.deepEqual(stats.map((s) => [s.month, s.classes, s.students, s.pct]), [
    ["2026-11", 2, 2, 67], ["2026-12", 0, 0, null], ["2027-01", 1, 1, 0],
  ]);
});
