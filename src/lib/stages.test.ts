import { test } from "node:test";
import assert from "node:assert/strict";
import { furthestStage } from "./stages.ts";

test("no interviews has no stage", () => assert.equal(furthestStage([]), null));
test("furthest step wins regardless of order", () => {
  assert.equal(furthestStage([
    { stage: "offer", heldOn: "2027-01-10" }, { stage: "applied", heldOn: "2027-01-20" }, { stage: "interviewed", heldOn: "2027-01-05" },
  ]), "offer");
});
test("a later outcome replaces the step", () => {
  assert.equal(furthestStage([{ stage: "offer", heldOn: "2027-01-10" }, { stage: "offer_withdrawn", heldOn: "2027-01-15" }]), "offer_withdrawn");
});
test("an earlier rejection doesn't hide a later offer", () => {
  assert.equal(furthestStage([{ stage: "not_selected", heldOn: "2027-01-02" }, { stage: "placed", heldOn: "2027-02-01" }]), "placed");
});
test("only outcomes shows the latest outcome", () => {
  assert.equal(furthestStage([{ stage: "not_selected", heldOn: "2027-01-02" }, { stage: "declined", heldOn: "2027-01-09" }]), "declined");
});
