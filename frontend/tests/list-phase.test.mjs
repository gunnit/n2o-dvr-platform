// What a screen that lists the tenant's clients shows. The rule this pins:
// a list that could not be loaded is an error, never "you have no clients".
import assert from "node:assert/strict";
import test from "node:test";

import { listPhase } from "../src/lib/list-phase.ts";

test("while the request is in flight the screen is loading", () => {
  assert.equal(listPhase({ loading: true, failed: false, count: 0 }), "loading");
});

test("a failed load is an error, not an empty portfolio", () => {
  assert.equal(listPhase({ loading: false, failed: true, count: 0 }), "error");
});

test("a retry in flight shows loading again, not the old error", () => {
  assert.equal(listPhase({ loading: true, failed: true, count: 0 }), "loading");
});

test("a loaded list with no clients is empty", () => {
  assert.equal(listPhase({ loading: false, failed: false, count: 0 }), "empty");
});

test("a loaded list with clients is ready", () => {
  assert.equal(listPhase({ loading: false, failed: false, count: 3 }), "ready");
});

test("a failed refresh does not hide clients that were already loaded", () => {
  assert.equal(listPhase({ loading: false, failed: true, count: 3 }), "ready");
});
