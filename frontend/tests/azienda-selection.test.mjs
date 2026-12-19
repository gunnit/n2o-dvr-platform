import assert from "node:assert/strict";
import test from "node:test";

import { initialAziendaId } from "../src/lib/azienda-selection.ts";

// Valutazioni and Documenti open on a client picker. Coming from a client page
// the client is already known (`?azienda=<id>`), and a tenant with a single
// company has nothing to choose: in both cases the picker starts filled in.

const A = { id: "a-1" };
const B = { id: "b-2" };

test("the client named in the link is preselected", () => {
  assert.equal(initialAziendaId("b-2", [A, B]), "b-2");
});

test("an id that is not among the tenant's clients is ignored", () => {
  assert.equal(initialAziendaId("someone-else", [A, B]), "");
});

test("a tenant with a single client gets it preselected", () => {
  assert.equal(initialAziendaId(null, [A]), "a-1");
});

test("a stale link falls back to the only client there is", () => {
  assert.equal(initialAziendaId("deleted", [A]), "a-1");
});

test("with several clients and no link nothing is preselected", () => {
  assert.equal(initialAziendaId(null, [A, B]), "");
  assert.equal(initialAziendaId(undefined, [A, B]), "");
  assert.equal(initialAziendaId("", [A, B]), "");
});

test("nothing is preselected while the list is still empty", () => {
  assert.equal(initialAziendaId("a-1", []), "");
});

// ---------------------------------------------------------------------------
// Going back to the hub from a valutazione keeps the client.
// ---------------------------------------------------------------------------

import { assessmentsHubHref } from "../src/lib/azienda-selection.ts";

const UUID = "a3914126-7a0e-42a1-afc8-c97c8b91d2b0";

test("the way back from a valutazione names its client", () => {
  assert.equal(
    assessmentsHubHref(`/assessments/risk/${UUID}`),
    `/assessments?azienda=${UUID}`,
  );
  assert.equal(
    assessmentsHubHref(`/assessments/rischio-chimico/${UUID}`),
    `/assessments?azienda=${UUID}`,
  );
});

test("deeper pages of a valutazione still name the client", () => {
  assert.equal(
    assessmentsHubHref(`/assessments/pos/${UUID}/cantieri/12`),
    `/assessments?azienda=${UUID}`,
  );
});

test("anything that is not a client's valutazione links to the plain hub", () => {
  assert.equal(assessmentsHubHref("/assessments"), "/assessments");
  assert.equal(assessmentsHubHref("/assessments/risk"), "/assessments");
  assert.equal(assessmentsHubHref("/assessments/risk/not-an-id"), "/assessments");
  assert.equal(assessmentsHubHref(`/aziende/${UUID}`), "/assessments");
});
