// Rischio incendio: what happens to the measures an assessor selected when
// the level of the area changes. The recommended measures are one list per
// level and the lists share nothing, so a selection made at "Basso" names
// none of the measures of "Alto".
import assert from "node:assert/strict";
import test from "node:test";

import {
  measureLines,
  selectionForLevel,
  staleMeasures,
} from "../src/components/assessments/incendio/incendio-measure-selection.ts";

const BY_LEVEL = {
  Basso: ["Estintori: verifica semestrale.", "Vie di esodo: controllo periodico."],
  Medio: ["Rilevazione automatica incendi.", "Compartimentazione.", "Addetti formati livello 2."],
  Alto: ["Misure straordinarie.", "Professionista antincendio.", "SCIA ai Vigili del Fuoco."],
};
const OWN = "Armadio ignifugo per le vernici.";

test("a saved selection is one measure per line, without blanks", () => {
  assert.deepEqual(measureLines(" a \n\n b\n"), ["a", "b"]);
  assert.deepEqual(measureLines(""), []);
  assert.deepEqual(measureLines(null), []);
});

// --- measures of another level ----------------------------------------------

test("an untouched checklist follows the level by itself: nothing is out of place", () => {
  assert.deepEqual(staleMeasures(null, "Alto", BY_LEVEL), []);
});

test("measures recommended for another level are out of place at this one", () => {
  const saved = [BY_LEVEL.Basso[0], OWN, BY_LEVEL.Basso[1]].join("\n");
  assert.deepEqual(staleMeasures(saved, "Alto", BY_LEVEL), BY_LEVEL.Basso);
});

test("a selection made at this level has nothing out of place", () => {
  const saved = [BY_LEVEL.Medio[0], BY_LEVEL.Medio[2], OWN].join("\n");
  assert.deepEqual(staleMeasures(saved, "Medio", BY_LEVEL), []);
});

test("the assessor's own measures are never out of place", () => {
  assert.deepEqual(staleMeasures(OWN, "Basso", BY_LEVEL), []);
});

test("a measure recommended at this level too is not out of place", () => {
  const shared = "Piano di emergenza aggiornato.";
  const lists = { ...BY_LEVEL, Basso: [...BY_LEVEL.Basso, shared], Medio: [...BY_LEVEL.Medio, shared] };
  assert.deepEqual(staleMeasures(shared, "Medio", lists), []);
});

// --- the selection after a change of level ----------------------------------

test("after a change of level the new level's measures are all selected", () => {
  const atBasso = BY_LEVEL.Basso[0];
  assert.equal(selectionForLevel(atBasso, "Alto", BY_LEVEL), BY_LEVEL.Alto.join("\n"));
});

test("the assessor's own measures are kept, after the recommended ones", () => {
  const atBasso = [OWN, BY_LEVEL.Basso[1]].join("\n");
  assert.equal(
    selectionForLevel(atBasso, "Medio", BY_LEVEL),
    [...BY_LEVEL.Medio, OWN].join("\n"),
  );
});

test("a checklist emptied on purpose is filled again for the new level", () => {
  assert.equal(selectionForLevel("", "Medio", BY_LEVEL), BY_LEVEL.Medio.join("\n"));
});

test("an untouched checklist stays untouched: it already follows the level", () => {
  assert.equal(selectionForLevel(null, "Alto", BY_LEVEL), null);
});

test("an own measure written twice is kept once", () => {
  assert.equal(
    selectionForLevel([OWN, OWN].join("\n"), "Basso", BY_LEVEL),
    [...BY_LEVEL.Basso, OWN].join("\n"),
  );
});

test("the result has nothing out of place, and applying it again changes nothing", () => {
  const atBasso = [BY_LEVEL.Basso[0], OWN].join("\n");
  const atAlto = selectionForLevel(atBasso, "Alto", BY_LEVEL);
  assert.deepEqual(staleMeasures(atAlto, "Alto", BY_LEVEL), []);
  assert.equal(selectionForLevel(atAlto, "Alto", BY_LEVEL), atAlto);
});

test("going back to a level restores its recommended measures, not the earlier ticks", () => {
  // The ticks removed at "Basso" are not remembered across a change of level:
  // the assessor is told the list was replaced and reviews it again.
  const atBasso = BY_LEVEL.Basso[0];
  const atMedio = selectionForLevel(atBasso, "Medio", BY_LEVEL);
  assert.equal(selectionForLevel(atMedio, "Basso", BY_LEVEL), BY_LEVEL.Basso.join("\n"));
});
