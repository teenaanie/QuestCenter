import { test } from "node:test";
import assert from "node:assert/strict";
import { moduleMatches } from "./module-match.ts";

test("content modules match the programme's module titles", () => {
  assert.ok(moduleMatches("Visualising Data using Tableau", "Tableau"));
  assert.ok(moduleMatches("Introduction to Python", "Python basics"));
  assert.ok(moduleMatches("Introduction to Statistics", "Introduction to statistics"));
  assert.ok(moduleMatches("Pandas", "Pandas"));
  assert.ok(!moduleMatches("Data Analytics with Python", "Python basics"));
  assert.ok(!moduleMatches("NumPy", "Pandas"));
  assert.ok(!moduleMatches("Pandas", ""));
});
