import { test } from "node:test";
import assert from "node:assert/strict";
import { spreadModules } from "./plan-spread.ts";

const mods = [
  { title: "Statistics", hours: 20, topics: ["a", "b", "c", "d"] },
  { title: "Excel", hours: 10, topics: ["e", "f"] },
  { title: "Python", hours: 30, topics: ["g", "h", "i"] },
];

test("gives exactly the units asked for, in module order", () => {
  const u = spreadModules(mods, 12);
  assert.equal(u.length, 12);
  const order = [...new Set(u.map((x) => x.module_title))];
  assert.deepEqual(order, ["Statistics", "Excel", "Python"]);
});

test("units follow the hours: the longest module gets the most units", () => {
  const u = spreadModules(mods, 12);
  const n = (t: string) => u.filter((x) => x.module_title === t).length;
  assert.ok(n("Python") > n("Statistics") && n("Statistics") > n("Excel"));
});

test("a module over several units is split into parts with its topics shared out", () => {
  const u = spreadModules(mods, 12).filter((x) => x.module_title === "Statistics");
  assert.match(u[0].title, /part 1 of/);
  assert.deepEqual(u.flatMap((x) => x.topics).filter((t) => t !== "Practice and revision"), ["a", "b", "c", "d"]);
});

test("fewer units than modules: every module still appears", () => {
  const u = spreadModules(mods, 2);
  assert.equal(u.length, 2);
  const all = u.map((x) => x.title).join(" ");
  for (const m of mods) assert.ok(all.includes(m.title), m.title);
});

test("no modules or no units", () => {
  assert.equal(spreadModules([], 3).length, 3);
  assert.equal(spreadModules(mods, 0).length, 0);
});
