// The two buttons in the client page header: which one is the primary action
// and what the survey button is called.
import { test } from "node:test";
import assert from "node:assert/strict";

import { clientHeaderActions, surveyStage } from "../src/lib/azienda-actions.ts";

test("a survey never opened is at the start", () => {
  for (const s of ["draft", "", null, undefined]) {
    assert.equal(surveyStage(s), "start", String(s));
  }
});

test("a survey under way, on a wizard step or reopened for revision is resumed", () => {
  for (const s of ["in_progress", "step_1", "step_6", "in_revisione"]) {
    assert.equal(surveyStage(s), "resume", s);
  }
});

test("a delivered survey is reviewed", () => {
  for (const s of ["completed", "firmato", "Firmato"]) {
    assert.equal(surveyStage(s), "review", s);
  }
});

test("an unknown status is treated as not started, like the status badge does", () => {
  assert.equal(surveyStage("qualcosa"), "start");
});

test("before the survey is submitted the survey is the primary action and documents are blocked", () => {
  const a = clientHeaderActions("draft");
  assert.equal(a.primary, "survey");
  assert.equal(a.surveyLabel, "Inizia sopralluogo");
  assert.equal(a.generateBlocked, true);
  assert.equal(
    a.generateHint,
    "Completa e firma il sopralluogo prima di generare i documenti",
  );

  const b = clientHeaderActions("in_progress");
  assert.equal(b.primary, "survey");
  assert.equal(b.surveyLabel, "Riprendi sopralluogo");
  assert.equal(b.generateBlocked, true);
});

test("once the survey is delivered, generating documents is the primary action", () => {
  const a = clientHeaderActions("completed");
  assert.equal(a.primary, "generate");
  assert.equal(a.surveyLabel, "Apri sopralluogo");
  assert.equal(a.generateBlocked, false);
  assert.equal(a.generateHint, undefined);
});

test("a survey in revision can still generate documents, as the server allows", () => {
  const a = clientHeaderActions("in_revisione");
  assert.equal(a.primary, "generate");
  assert.equal(a.surveyLabel, "Riprendi sopralluogo");
  assert.equal(a.generateBlocked, false);
});
