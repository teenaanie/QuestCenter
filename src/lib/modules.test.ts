import { test } from "node:test";
import assert from "node:assert/strict";
import { parseModules, formatModules } from "./modules.ts";

test("modules round-trip through the text box", () => {
  const r = parseModules("Python basics | 10 | variables; loops\n\nPandas | 12");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.modules, [
    { title: "Python basics", hours: 10, topics: ["variables", "loops"] },
    { title: "Pandas", hours: 12, topics: [] },
  ]);
  assert.equal(formatModules(r.modules), "Python basics | 10 | variables; loops\nPandas | 12");
});

test("bad module lines are explained", () => {
  assert.equal(parseModules("").ok, false);
  const r = parseModules("Good | 3\nX | lots");
  assert.ok(!r.ok && r.message.startsWith("Line 2"));
});
