// "Prossimi passi" on the client page: which steps a fascicolo shows, which
// one is next, and what the folded one-line summary says.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  computeNextSteps,
  summarizeNextSteps,
  isSurveySubmitted,
} from "../src/lib/next-steps.ts";

const AMB = ["a1", "a2"];
const evaluated = (ambiente_id) => ({
  ambiente_id,
  applicabile: true,
  probabilita_p: 2,
  danno_d: 2,
});
const base = {
  surveyStatus: "draft",
  descrizione: "",
  ambienteIds: AMB,
  rischi: [],
  documenti: [],
  miglioramentoCount: null,
  generatingDocs: false,
};
const ids = (steps) => steps.map((s) => s.id);
const byId = (steps, id) => steps.find((s) => s.id === id);

test("a new client shows survey, description and a blocked documents step", () => {
  const steps = computeNextSteps(base);
  assert.deepEqual(ids(steps), ["sopralluogo", "descrizione", "documenti"]);
  assert.equal(byId(steps, "sopralluogo").status, "todo");
  assert.deepEqual(byId(steps, "sopralluogo").cta, {
    label: "Riprendi sopralluogo",
    action: "resume-survey",
    primary: true,
  });
  assert.equal(byId(steps, "documenti").status, "blocked");
  assert.equal(byId(steps, "documenti").cta, undefined);
});

test("a delivered survey unlocks the risk, specialist and documents steps", () => {
  const steps = computeNextSteps({ ...base, surveyStatus: "completed" });
  assert.deepEqual(ids(steps), [
    "sopralluogo",
    "descrizione",
    "valuta-rischi",
    "valutazioni",
    "documenti",
  ]);
  assert.equal(byId(steps, "sopralluogo").status, "done");
  assert.equal(byId(steps, "sopralluogo").cta, undefined);
  assert.equal(byId(steps, "documenti").status, "todo");
  assert.equal(byId(steps, "documenti").cta.action, "generate-docs");
});

test("a signed survey counts as delivered whatever the letter case", () => {
  const steps = computeNextSteps({ ...base, surveyStatus: "Firmato" });
  assert.equal(byId(steps, "sopralluogo").status, "done");
});

test("risk step: todo with no values, warning when some environments are valued, done when all are", () => {
  const none = computeNextSteps({ ...base, surveyStatus: "completed" });
  assert.equal(byId(none, "valuta-rischi").status, "todo");
  assert.equal(byId(none, "valuta-rischi").cta.action, "open-rischi");

  const some = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi: [evaluated("a1")],
  });
  assert.equal(byId(some, "valuta-rischi").status, "warning");

  const all = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi: [evaluated("a1"), evaluated("a2")],
  });
  assert.equal(byId(all, "valuta-rischi").status, "done");
  assert.deepEqual(byId(all, "valuta-rischi").cta, {
    label: "Rivedi rischi",
    action: "edit-rischi",
    primary: false,
  });
});

test("a risk without P and D does not count as valued", () => {
  const steps = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi: [
      { ambiente_id: "a1", applicabile: true, probabilita_p: null, danno_d: 2 },
      evaluated("a2"),
    ],
  });
  assert.equal(byId(steps, "valuta-rischi").status, "warning");
});

test("improvement plan appears only with an applicable risk and a loaded count", () => {
  const rischi = [evaluated("a1")];
  const notLoaded = computeNextSteps({ ...base, surveyStatus: "completed", rischi });
  assert.equal(byId(notLoaded, "miglioramento"), undefined);

  const empty = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi,
    miglioramentoCount: 0,
  });
  assert.equal(byId(empty, "miglioramento").status, "todo");
  assert.equal(byId(empty, "miglioramento").cta.label, "Apri e genera");

  const one = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi,
    miglioramentoCount: 1,
  });
  assert.equal(byId(one, "miglioramento").status, "done");
  assert.match(byId(one, "miglioramento").detail, /^1 misura nel Programma/);

  const notApplicable = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    rischi: [{ ...evaluated("a1"), applicabile: false }],
    miglioramentoCount: 3,
  });
  assert.equal(byId(notApplicable, "miglioramento"), undefined);
});

test("documents step: ready documents are done, stale ones a warning", () => {
  const ready = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    documenti: [{ status: "completed", stale_snapshot: false }],
  });
  assert.equal(byId(ready, "documenti").status, "done");
  assert.equal(byId(ready, "documenti").detail, "1 documento pronto al download.");

  const stale = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    documenti: [
      { status: "completed", stale_snapshot: true },
      { status: "completed", stale_snapshot: true },
    ],
  });
  assert.equal(byId(stale, "documenti").status, "warning");
  assert.match(byId(stale, "documenti").detail, /^2 documenti da rigenerare/);
  assert.equal(byId(stale, "documenti").cta.action, "open-documenti");
});

test("while a batch is starting the generate button says so", () => {
  const steps = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    generatingDocs: true,
  });
  assert.equal(byId(steps, "documenti").cta.label, "Avvio in corso...");
});

test("a survey reopened for revision does not block documents: the server accepts it", () => {
  // backend/app/api/v1/documents.py _SURVEY_SUBMITTED_STATUSES
  assert.equal(isSurveySubmitted("in_revisione"), true);
  const steps = computeNextSteps({ ...base, surveyStatus: "in_revisione" });
  assert.equal(byId(steps, "documenti").status, "todo");
  // ...but the survey itself is open again, so it is not "done".
  assert.equal(byId(steps, "sopralluogo").status, "todo");
});

test("draft, in-progress and wizard-step statuses are not submitted", () => {
  for (const s of ["draft", "in_progress", "step_3", "", null, undefined]) {
    assert.equal(isSurveySubmitted(s), false, String(s));
  }
  for (const s of ["completed", "firmato", "in_revisione"]) {
    assert.equal(isSurveySubmitted(s), true, s);
  }
});

test("the specialist-assessments step is optional: it never blocks 'all done'", () => {
  const steps = computeNextSteps({ ...base, surveyStatus: "completed" });
  assert.equal(byId(steps, "valutazioni").optional, true);
  assert.equal(byId(steps, "sopralluogo").optional, undefined);
});

test("summary: counts required steps and names the first one still open", () => {
  const s = summarizeNextSteps(computeNextSteps(base));
  assert.equal(s.done, 0);
  assert.equal(s.total, 3);
  assert.equal(s.next.id, "sopralluogo");
  assert.equal(s.allDone, false);
});

test("summary: a done step is skipped, a warning step is a next step", () => {
  const steps = computeNextSteps({
    ...base,
    surveyStatus: "completed",
    descrizione: "Officina meccanica",
    rischi: [evaluated("a1")],
    miglioramentoCount: 2,
  });
  const s = summarizeNextSteps(steps);
  assert.equal(s.next.id, "valuta-rischi");
  assert.equal(s.next.status, "warning");
  // required: sopralluogo, descrizione, valuta-rischi, miglioramento, documenti
  assert.equal(s.total, 5);
  assert.equal(s.done, 3);
});

test("summary: everything required done means all done, even with the optional step open", () => {
  const steps = computeNextSteps({
    ...base,
    surveyStatus: "firmato",
    descrizione: "Officina meccanica",
    rischi: [evaluated("a1"), evaluated("a2")],
    miglioramentoCount: 4,
    documenti: [{ status: "completed", stale_snapshot: false }],
  });
  const s = summarizeNextSteps(steps);
  assert.equal(s.allDone, true);
  assert.equal(s.next, null);
  assert.equal(s.done, s.total);
  assert.equal(s.total, 5);
});

test("summary: a blocked step is never the next step", () => {
  const steps = computeNextSteps({ ...base, descrizione: "x" });
  // sopralluogo todo, descrizione done, documenti blocked
  const s = summarizeNextSteps(steps);
  assert.equal(s.next.id, "sopralluogo");
  const onlyBlocked = summarizeNextSteps([
    { id: "documenti", status: "blocked", title: "Documenti", detail: "" },
  ]);
  assert.equal(onlyBlocked.next, null);
  assert.equal(onlyBlocked.allDone, false);
});

test("summary of no steps is not 'all done'", () => {
  const s = summarizeNextSteps([]);
  assert.deepEqual(s, {
    done: 0,
    total: 0,
    next: null,
    nextCta: null,
    allDone: false,
  });
});

// The folded line sits right under the page header, which already holds the
// survey button and the "Genera documenti" button.
test("folded line: a next step the header cannot do keeps its own button", () => {
  const s = summarizeNextSteps(
    computeNextSteps({ ...base, surveyStatus: "firmato", descrizione: "" }),
  );
  assert.equal(s.next.id, "descrizione");
  assert.deepEqual(s.nextCta, { label: "Apri", action: "open-descrizione" });
});

test("folded line: no second survey button under the header's own", () => {
  const s = summarizeNextSteps(computeNextSteps(base));
  assert.equal(s.next.id, "sopralluogo");
  assert.equal(s.nextCta, null);
});

test("folded line: no second 'Genera documenti' under the header's own", () => {
  const s = summarizeNextSteps(
    computeNextSteps({
      ...base,
      surveyStatus: "firmato",
      descrizione: "Officina meccanica",
      rischi: AMB.map(evaluated),
      miglioramentoCount: 3,
    }),
  );
  assert.equal(s.next.id, "documenti");
  assert.equal(s.next.cta.action, "generate-docs");
  assert.equal(s.nextCta, null);
});

test("folded line: nothing to press when every required step is done", () => {
  const s = summarizeNextSteps(
    computeNextSteps({
      ...base,
      surveyStatus: "firmato",
      descrizione: "Officina meccanica",
      rischi: AMB.map(evaluated),
      miglioramentoCount: 3,
      documenti: [{ status: "completed", stale_snapshot: false }],
    }),
  );
  assert.equal(s.allDone, true);
  assert.equal(s.nextCta, null);
});
