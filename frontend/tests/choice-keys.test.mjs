import assert from "node:assert/strict";
import test from "node:test";

import { nextChoice } from "../src/lib/ui/choice-keys.ts";

test("right and down move to the next value", () => {
  assert.equal(nextChoice(1, "ArrowRight", 1, 4), 2);
  assert.equal(nextChoice(2, "ArrowDown", 1, 4), 3);
});

test("left and up move to the previous value", () => {
  assert.equal(nextChoice(3, "ArrowLeft", 1, 4), 2);
  assert.equal(nextChoice(2, "ArrowUp", 1, 4), 1);
});

test("the ends hold: no wrap from 4 to 1, the scale has a direction", () => {
  assert.equal(nextChoice(4, "ArrowRight", 1, 4), 4);
  assert.equal(nextChoice(1, "ArrowLeft", 1, 4), 1);
  assert.equal(nextChoice(3, "ArrowRight", 1, 3), 3);
});

test("Home and End jump to the ends", () => {
  assert.equal(nextChoice(3, "Home", 1, 4), 1);
  assert.equal(nextChoice(2, "End", 1, 4), 4);
});

test("any other key is not the group's business", () => {
  for (const key of ["Tab", "Enter", " ", "a", "Escape"]) {
    assert.equal(nextChoice(2, key, 1, 4), null);
  }
});

test("a value outside the range is brought back in before moving", () => {
  assert.equal(nextChoice(9, "ArrowLeft", 1, 4), 3);
  assert.equal(nextChoice(0, "ArrowRight", 1, 4), 2);
});
