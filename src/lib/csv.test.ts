import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTable, readRows, templateCsv } from "./csv.ts";

test("reads CSV with quotes and commas inside quotes", () => {
  assert.deepEqual(parseTable('a,b\n"Pune, MH","say ""hi"""\n'), [["a", "b"], ["Pune, MH", 'say "hi"']]);
});

test("reads tab-separated rows pasted from a sheet, and Windows line ends", () => {
  assert.deepEqual(parseTable("x\ty\r\n1\t2\r\n\r\n"), [["x", "y"], ["1", "2"]]);
});

test("matches a header in any order and in any case", () => {
  const { rows, header } = readRows("Email,NAME\nasha@example.org,Asha", ["name", "email"]);
  assert.equal(header, true);
  assert.deepEqual(rows, [{ email: "asha@example.org", name: "Asha" }]);
});

test("without a header, takes columns in the template's order", () => {
  const { rows, header } = readRows("Asha,asha@example.org", ["name", "email"]);
  assert.equal(header, false);
  assert.deepEqual(rows, [{ name: "Asha", email: "asha@example.org" }]);
});

test("ignores columns it doesn't know and a byte-order mark", () => {
  const { rows } = readRows("﻿name,shoe size,email\nAsha,5,a@x.org", ["name", "email"]);
  assert.deepEqual(rows, [{ name: "Asha", email: "a@x.org" }]);
});

test("template round-trips", () => {
  const t = templateCsv(["name", "city"], ["Asha", "Pune, MH"]);
  assert.deepEqual(readRows(t, ["name", "city"]).rows, [{ name: "Asha", city: "Pune, MH" }]);
});

import { isoDate } from "./uploads.ts";
test("dates are read day first", () => {
  assert.equal(isoDate("5/7/2027"), "2027-07-05");
  assert.equal(isoDate("05-07-2027"), "2027-07-05");
  assert.equal(isoDate("2027-07-05"), "2027-07-05");
});
