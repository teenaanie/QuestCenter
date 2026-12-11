import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, unitsThatFit, pace, previewShift, unitState, nextClassDates, latestClassDate, isoWeekday, describeSlots } from "./schedule.ts";

test("weekly units with no breaks run back to back", () => {
  const s = schedule("2027-01-04", "weekly", 3, []);
  assert.deepEqual(s.map((x) => [x.startsOn, x.endsOn]), [
    ["2027-01-04", "2027-01-10"],
    ["2027-01-11", "2027-01-17"],
    ["2027-01-18", "2027-01-24"],
  ]);
});

test("a break pauses the plan and pushes later units back", () => {
  const s = schedule("2027-01-04", "weekly", 3, [{ starts_on: "2027-01-11", ends_on: "2027-01-17" }]);
  assert.equal(s[1].startsOn, "2027-01-18");
  assert.equal(s[2].endsOn, "2027-01-31");
});

test("a break in the middle of a unit stretches that unit", () => {
  const s = schedule("2027-01-04", "weekly", 1, [{ starts_on: "2027-01-06", ends_on: "2027-01-07" }]);
  assert.equal(s[0].endsOn, "2027-01-12");
  assert.equal(s[0].pausedDays, 2);
});

test("monthly units are 30 active days", () => {
  const s = schedule("2027-01-01", "monthly", 2, []);
  assert.equal(s[0].endsOn, "2027-01-30");
  assert.equal(s[1].startsOn, "2027-01-31");
});

test("units that fit shrink when a break is added", () => {
  assert.equal(unitsThatFit("2027-01-04", "2027-03-28", "weekly", []), 12);
  assert.equal(unitsThatFit("2027-01-04", "2027-03-28", "weekly", [{ starts_on: "2027-02-01", ends_on: "2027-02-14" }]), 10);
});

test("pace flags at-risk when behind by the threshold", () => {
  const s = schedule("2027-01-04", "weekly", 10, []);
  assert.deepEqual(pace(s, 1, "2027-02-01", "weekly", 2), { label: "behind", unitsBehind: 3, atRisk: true });
  assert.equal(pace(s, 4, "2027-02-01", "weekly", 2).label, "on track");
  assert.equal(pace(s, 0, "2026-12-01", "weekly", 2).label, "not started");
});

test("preview lists only the units that move", () => {
  const p = previewShift("2027-01-04", "weekly", 4, [], { starts_on: "2027-01-18", ends_on: "2027-01-24" });
  assert.deepEqual(p.moved.map((m) => m.index), [2, 3]);
  assert.equal(p.endAfter, "2027-02-07");
});

test("unit state", () => {
  const [slot] = schedule("2027-01-04", "weekly", 1, []);
  assert.equal(unitState(slot, "2027-01-20"), "overdue");
  assert.equal(unitState(slot, "2027-01-20", "done"), "done");
  assert.equal(unitState(slot, "2027-01-05"), "current");
  assert.equal(unitState(slot, "2027-01-01"), "upcoming");
});

test("a huge break cannot hang the scheduler", () => {
  const s = schedule("2027-01-04", "weekly", 2, [{ starts_on: "2027-01-01", ends_on: "2099-01-01" }]);
  assert.equal(s.length, 2);
});

test("next class dates skip breaks and other weekdays", () => {
  const slots = [{ weekday: 1, start_time: "10:00", end_time: "12:00" }, { weekday: 3, start_time: "10:00", end_time: "12:00" }];
  // 2027-01-04 is a Monday.
  assert.deepEqual(nextClassDates(slots, [], "2027-01-04", 3), ["2027-01-04", "2027-01-06", "2027-01-11"]);
  assert.deepEqual(nextClassDates(slots, [{ starts_on: "2027-01-05", ends_on: "2027-01-10" }], "2027-01-04", 3), ["2027-01-04", "2027-01-11", "2027-01-13"]);
  assert.deepEqual(nextClassDates([], [], "2027-01-04", 3), []);
  assert.deepEqual(nextClassDates(slots, [], "2027-01-04", 5, "2027-01-06"), ["2027-01-04", "2027-01-06"]);
});

test("latest class date is today on a class day, else the last one", () => {
  const slots = [{ weekday: 1, start_time: "10:00", end_time: "12:00" }];
  assert.equal(latestClassDate(slots, [], "2027-01-04"), "2027-01-04");
  assert.equal(latestClassDate(slots, [], "2027-01-07"), "2027-01-04");
  assert.equal(latestClassDate([], [], "2027-01-07"), "2027-01-07");
  assert.equal(isoWeekday("2027-01-10"), 7);
  assert.equal(describeSlots([{ weekday: 3, start_time: "10:00:00", end_time: "12:00:00" }, slots[0] as never]), "Mon, Wed 10:00–12:00");
});
