import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "./next-path.ts";

test("only join links are allowed after sign-in", () => {
  assert.equal(safeNext("/join/ab12cd34"), "/join/ab12cd34");
  assert.equal(safeNext("https://evil.example/join/ab12cd34"), null);
  assert.equal(safeNext("//evil.example"), null);
  assert.equal(safeNext("/join/../admin"), null);
  assert.equal(safeNext(undefined), null);
});
