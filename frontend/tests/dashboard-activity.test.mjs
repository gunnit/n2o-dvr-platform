import assert from "node:assert/strict";
import { test } from "node:test";

import { activityFor } from "../src/lib/dashboard-activity.ts";

test("a survey saved up to a step reads as an updated survey, not a new client", () => {
  for (const status of ["step_1", "step_4", "step_7"]) {
    assert.deepEqual(activityFor(status), {
      label: "Sopralluogo aggiornato ·",
      tone: "info",
    });
  }
});

test("the legacy in-progress status still reads as an updated survey", () => {
  assert.equal(activityFor("in_progress").label, "Sopralluogo aggiornato ·");
});

test("a delivered or signed survey reads as a completed DVR", () => {
  for (const status of ["completed", "firmato"]) {
    assert.deepEqual(activityFor(status), { label: "DVR completato ·", tone: "ok" });
  }
});

test("a survey reopened for revision says so", () => {
  assert.deepEqual(activityFor("in_revisione"), {
    label: "Revisione in corso ·",
    tone: "warn",
  });
});

test("a draft, a missing status and an unknown one read as a new client", () => {
  for (const status of ["draft", "", "step_x", "qualcosa", null, undefined]) {
    assert.equal(activityFor(status).label, "Nuova azienda ·");
  }
});
