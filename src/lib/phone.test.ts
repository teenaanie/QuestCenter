import { test } from "node:test";
import assert from "node:assert/strict";
import { normalisePhone, showPhone, PHONE_MESSAGE } from "./phone.ts";

test("normalises the usual ways of writing a mobile number", () => {
  for (const v of ["98765 43210", "+91-98765-43210", "098765 43210", "919876543210", "(+91) 98765-43210"]) {
    assert.equal(normalisePhone(v), "+919876543210");
  }
});

test("empty is null", () => {
  assert.equal(normalisePhone(""), null);
  assert.equal(normalisePhone("   "), null);
  assert.equal(normalisePhone(null), null);
});

test("refuses numbers that aren't Indian mobiles", () => {
  for (const v of ["12345", "5876543210", "98765432101", "+1 415 555 0100"]) {
    assert.throws(() => normalisePhone(v), { message: PHONE_MESSAGE });
  }
});

test("shows a stored number in two groups", () => {
  assert.equal(showPhone("+919876543210"), "98765 43210");
  assert.equal(showPhone(null), "");
});
