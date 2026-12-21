// Survey statuses as the API sends them, mapped to the badge, the chip and the
// step. While a survey is being filled in the API stores "step_N" (the step
// saved last, backend/app/api/v1/survey.py), never "in_progress".
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  matchesBucket,
  statusBucketFor,
  surveyStatusKey,
  surveyStep,
} from "../src/lib/ui/status-map.ts";

test("a survey saved up to a step is in progress, not a draft", () => {
  for (const s of ["step_1", "step_3", "step_7"]) {
    assert.equal(surveyStatusKey(s), "in_progress", s);
    assert.equal(statusBucketFor(s), "in_progress", s);
  }
  assert.equal(matchesBucket("step_2", "in_progress"), true);
  assert.equal(matchesBucket("step_2", "draft"), false);
});

test("the step saved last is read off the status", () => {
  assert.equal(surveyStep("step_1"), 1);
  assert.equal(surveyStep("step_7"), 7);
});

test("a status that names no step has no step", () => {
  for (const s of ["draft", "in_progress", "completed", "step_", "step_x", "step_0", "", null, undefined]) {
    assert.equal(surveyStep(s), null, String(s));
  }
});

test("the known statuses keep their own key", () => {
  for (const s of ["draft", "in_progress", "in_revisione", "completed", "firmato"]) {
    assert.equal(surveyStatusKey(s), s);
  }
});

test("anything else still reads as a draft", () => {
  for (const s of ["", null, undefined, "boh", "step_", "step_x", "step_0"]) {
    assert.equal(surveyStatusKey(s), "draft", String(s));
  }
});

test("delivered and signed share the 'completed' chip", () => {
  assert.equal(statusBucketFor("completed"), "completed");
  assert.equal(statusBucketFor("firmato"), "completed");
});
