import { test } from "node:test";
import assert from "node:assert/strict";
import { isMapsLink, mapsLink, webLink } from "./links.ts";

test("Google Maps links are recognised", () => {
  for (const ok of [
    "https://maps.app.goo.gl/abc123",
    "https://goo.gl/maps/xyz",
    "https://www.google.com/maps/place/Pune",
    "https://www.google.co.in/maps/@18.5,73.8,15z",
    "https://maps.google.com/?q=Pune",
  ]) assert.equal(isMapsLink(ok), true, ok);
  for (const bad of ["http://maps.app.goo.gl/abc", "https://example.org/maps", "https://bing.com/maps", "https://maps.app.goo.gl/a b"])
    assert.equal(isMapsLink(bad), false, bad);
});

test("empty optional links become null; bad ones get a friendly message", () => {
  assert.equal(mapsLink.parse(""), null);
  assert.equal(webLink.parse(undefined), null);
  const r = mapsLink.safeParse("https://example.org/x");
  assert.equal(r.success, false);
  assert.match(r.error!.issues[0].message, /Google Maps link/);
});

test("websites get https added and http upgraded", () => {
  assert.equal(webLink.parse("example.org"), "https://example.org");
  assert.equal(webLink.parse("http://example.org/about"), "https://example.org/about");
  assert.equal(webLink.safeParse("not a site").success, false);
});
