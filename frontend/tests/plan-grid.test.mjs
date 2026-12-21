// The plan cards sit in a three-column grid from `xl`. A plan left alone on
// the last row (Enterprise, the fourth consultant plan) becomes a full-width
// band instead of a lone card beside two empty columns.
import assert from "node:assert/strict";
import test from "node:test";

import { isBandPlan } from "../src/components/billing/plan-grid.ts";

test("the fourth of four plans is the band", () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => isBandPlan(i, 4)), [false, false, false, true]);
});

test("three plans fill one row: no band", () => {
  assert.deepEqual([0, 1, 2].map((i) => isBandPlan(i, 3)), [false, false, false]);
});

test("a single plan is a card, not a band", () => {
  assert.equal(isBandPlan(0, 1), false);
});

test("a last row of two or three plans has no band", () => {
  assert.equal(isBandPlan(4, 5), false);
  assert.equal(isBandPlan(5, 6), false);
});

test("seven plans: only the seventh is the band", () => {
  assert.deepEqual([3, 6].map((i) => isBandPlan(i, 7)), [false, true]);
});
