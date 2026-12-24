import assert from "node:assert/strict";
import test from "node:test";

import {
  STEP_INDEX,
  SURVEY_STEP_COUNT,
  SURVEY_STEP_LIST,
  stepPosition,
  stepRows,
  stepToReport,
} from "../src/lib/survey-steps.ts";
import { SURVEY_STEPS } from "../src/lib/ui/status-map.ts";

const NONE = [false, false, false, false, false, false, false];
const ALL = [true, true, true, true, true, true, true];

function rows(over = {}) {
  return stepRows({
    currentStep: 0,
    isSigned: false,
    visited: new Set([0]),
    complete: NONE,
    ...over,
  });
}

test("the wizard has seven steps, in the order the operator walks the site", () => {
  assert.deepEqual(
    SURVEY_STEP_LIST.map((step) => step.key),
    ["azienda", "ambienti", "attrezzature", "persone", "dpi_rischi", "sostanze", "riepilogo"],
  );
  assert.equal(SURVEY_STEP_COUNT, 7);
});

test("the count the dashboard prints is the wizard's own", () => {
  assert.equal(SURVEY_STEPS, SURVEY_STEP_COUNT);
});

test("STEP_INDEX finds a step by key, so a reorder cannot misroute a link", () => {
  for (const [index, step] of SURVEY_STEP_LIST.entries()) {
    assert.equal(STEP_INDEX[step.key], index);
  }
});

test("attrezzature, DPI and sostanze are the optional steps", () => {
  assert.deepEqual(
    SURVEY_STEP_LIST.filter((step) => !step.required).map((step) => step.key),
    ["attrezzature", "dpi_rischi", "sostanze"],
  );
  assert.deepEqual(
    rows().filter((row) => row.optional).map((row) => row.key),
    ["attrezzature", "dpi_rischi", "sostanze"],
  );
});

test("labels are sentence case", () => {
  assert.deepEqual(
    SURVEY_STEP_LIST.map((step) => step.label),
    [
      "Dati azienda",
      "Ambienti",
      "Attrezzature",
      "Persone",
      "DPI e rischi specifici",
      "Sostanze chimiche",
      "Riepilogo",
    ],
  );
});

test("a new survey: the first step is current, the others wait", () => {
  const list = rows();
  assert.equal(list.length, 7);
  assert.deepEqual(
    list.map((row) => row.state),
    ["current", "todo", "todo", "todo", "todo", "todo", "todo"],
  );
  assert.equal(list[0].disabled, false);
  assert.equal(list[0].hint, null);
  for (const row of list.slice(1)) {
    assert.equal(row.disabled, true);
    assert.equal(row.hint, "Completa i passi precedenti per aprire questo passo");
  }
  assert.deepEqual(list.map((row) => row.number), [1, 2, 3, 4, 5, 6, 7]);
});

test("a step already opened can be reopened even when incomplete", () => {
  const list = rows({ currentStep: 0, visited: new Set([0, 3]) });
  assert.equal(list[3].state, "todo");
  assert.equal(list[3].disabled, false);
  assert.equal(list[3].hint, null);
});

test("a complete step can be opened even if this browser never visited it", () => {
  const complete = [true, true, false, true, false, false, false];
  const list = rows({ currentStep: 0, visited: new Set([0]), complete });
  assert.equal(list[1].state, "done");
  assert.equal(list[1].disabled, false);
  assert.equal(list[3].state, "done");
  assert.equal(list[3].disabled, false);
  assert.equal(list[2].disabled, true);
});

test("the current step reads as current even when it is complete", () => {
  const list = rows({ currentStep: 1, visited: new Set([0, 1]), complete: [true, true, false, false, false, false, false] });
  assert.equal(list[1].state, "current");
  assert.equal(list[0].state, "done");
});

test("a signed survey: every step is done and only the riepilogo opens", () => {
  const list = rows({ currentStep: 6, isSigned: true, visited: new Set([0, 1, 2, 3, 4, 5, 6]), complete: ALL });
  assert.deepEqual(list.map((row) => row.state), Array(7).fill("done"));
  assert.deepEqual(
    list.map((row) => row.disabled),
    [true, true, true, true, true, true, false],
  );
  assert.equal(
    list[0].hint,
    "Sopralluogo firmato: apri una revisione per modificare",
  );
  assert.equal(list[6].hint, null);
});

test("position: the words and the share of the bar", () => {
  assert.deepEqual(stepPosition(0), { number: 1, total: 7, label: "Passo 1 di 7", percent: 14 });
  assert.deepEqual(stepPosition(3), { number: 4, total: 7, label: "Passo 4 di 7", percent: 57 });
  assert.deepEqual(stepPosition(6), { number: 7, total: 7, label: "Passo 7 di 7", percent: 100 });
});

test("position never leaves the list", () => {
  assert.equal(stepPosition(-2).label, "Passo 1 di 7");
  assert.equal(stepPosition(40).label, "Passo 7 di 7");
  assert.equal(stepPosition(40).percent, 100);
});

// --- the step reported to the server on "Avanti" ----------------------------

test("leaving a step with Avanti reports that step, counted from 1 as the API does", () => {
  assert.equal(stepToReport(STEP_INDEX.azienda, "draft"), 1);
  assert.equal(stepToReport(STEP_INDEX.persone, "step_2"), 4);
  assert.equal(stepToReport(STEP_INDEX.sostanze, "step_5"), 6);
});

test("a survey with no status yet reports like a draft", () => {
  assert.equal(stepToReport(STEP_INDEX.azienda, undefined), 1);
  assert.equal(stepToReport(STEP_INDEX.azienda, null), 1);
});

test("the riepilogo has no Avanti: nothing is reported from it", () => {
  assert.equal(stepToReport(STEP_INDEX.riepilogo, "step_6"), null);
});

test("a survey already handed in reports nothing: its status is not a step", () => {
  for (const status of ["firmato", "completed", "in_revisione"]) {
    assert.equal(stepToReport(STEP_INDEX.ambienti, status), null, status);
  }
});

test("an index outside the list reports nothing", () => {
  assert.equal(stepToReport(-1, "draft"), null);
  assert.equal(stepToReport(SURVEY_STEP_COUNT, "draft"), null);
  assert.equal(stepToReport(1.5, "draft"), null);
});
