// Rischio incendio: the areas fold to rows, one open at a time. What a row
// says, which one is open, and the wording around the save.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  archivedLabel,
  areaRowView,
  areeLabel,
  azioneConsigliata,
  initialOpenArea,
  newArea,
  nextScore,
  openAfterRemove,
  saveHint,
  savedMessage,
  toggleArea,
} from "../src/components/assessments/incendio/incendio-areas.ts";

const area = (over = {}) => ({
  index: 0,
  nome: "Magazzino vernici",
  livello: "Medio",
  totale: 6,
  valid: true,
  ...over,
});

// --- the row ---------------------------------------------------------------

test("a row says which area it is, its name and its level out of nine", () => {
  assert.deepEqual(areaRowView(area({ index: 1 })), {
    ordinal: "Area 2",
    name: "Magazzino vernici",
    level: "Medio · 6/9",
    issue: null,
    note: null,
  });
});

test("an area whose saved measures belong to another level says so on its row", () => {
  const row = areaRowView(area({ staleMeasures: 2 }));
  assert.equal(row.note, "Misure da rivedere");
  // A note, not an issue: it does not block the save.
  assert.equal(row.issue, null);
});

test("no measure of another level, no note", () => {
  assert.equal(areaRowView(area({ staleMeasures: 0 })).note, null);
  assert.equal(areaRowView(area()).note, null);
});

test("an area that blocks the save says that first, not the note", () => {
  const row = areaRowView(area({ valid: false, staleMeasures: 1 }));
  assert.equal(row.issue, "Da correggere");
  assert.equal(row.note, null);
});

test("an area without a name says so, and a blank name is no name", () => {
  for (const nome of ["", "   "]) {
    const row = areaRowView(area({ nome, valid: false }));
    assert.equal(row.name, null, JSON.stringify(nome));
    assert.equal(row.issue, "Manca il nome");
  }
});

test("a named area with a field out of range is to be corrected", () => {
  assert.equal(areaRowView(area({ valid: false })).issue, "Da correggere");
});

test("an area whose three scores are not all set has no level yet", () => {
  const row = areaRowView(area({ livello: null, totale: null }));
  assert.equal(row.level, null);
  assert.equal(row.issue, "Punteggi incompleti");
});

// A new area has no scores, so the form schema calls it invalid. The row has
// to say what is actually missing: "Da correggere" would send the assessor
// looking for a wrong field that is not there.
test("a named area that nobody has scored yet asks for the scores, not for a correction", () => {
  const row = areaRowView(area({ livello: null, totale: null, valid: false }));
  assert.equal(row.issue, "Punteggi incompleti");
  assert.equal(
    saveHint([row]),
    "Prima di salvare: Area 1 «Magazzino vernici» (punteggi incompleti).",
  );
});

test("a scored area with another field out of range is still to be corrected", () => {
  assert.equal(
    areaRowView(area({ livello: "Basso", totale: 3, valid: false })).issue,
    "Da correggere",
  );
});

// --- a new area ------------------------------------------------------------

// Prefilled at 1-1-1 a new area read "Basso · 3/9" and could be archived
// without anyone having assessed it (audit of 7 Sep 2026, F6).
test("a new area starts with no name and none of the three scores", () => {
  const blank = newArea();
  assert.equal(blank.nome, "");
  assert.equal(blank.ambiente_id, null);
  for (const key of ["inf", "si", "pi"]) {
    assert.equal(blank[key], undefined, key);
  }
  assert.deepEqual(
    [blank.estintori_presenti, blank.idranti_presenti, blank.uscite_emergenza],
    [0, 0, 0],
  );
  assert.equal(blank.misure_prevenzione, null);
});

test("each new area is its own object", () => {
  assert.notEqual(newArea(), newArea());
});

// --- which area is open ----------------------------------------------------

test("a form with one area opens on it; several areas open folded", () => {
  assert.equal(initialOpenArea(1), 0);
  assert.equal(initialOpenArea(4), null);
  assert.equal(initialOpenArea(0), null);
});

test("opening an area closes the one that was open; clicking the open one folds it", () => {
  assert.equal(toggleArea(null, 2), 2);
  assert.equal(toggleArea(0, 2), 2);
  assert.equal(toggleArea(2, 2), null);
});

test("removing the open area leaves all folded", () => {
  assert.equal(openAfterRemove(1, 1), null);
});

test("removing an area above the open one keeps the same area open", () => {
  assert.equal(openAfterRemove(3, 1), 2);
});

test("removing an area below the open one changes nothing", () => {
  assert.equal(openAfterRemove(1, 3), 1);
  assert.equal(openAfterRemove(null, 0), null);
});

// --- the score control -----------------------------------------------------

test("arrow keys move the score by one and stop at the ends", () => {
  assert.equal(nextScore(1, "ArrowRight"), 2);
  assert.equal(nextScore(2, "ArrowDown"), 3);
  assert.equal(nextScore(3, "ArrowRight"), 3);
  assert.equal(nextScore(2, "ArrowLeft"), 1);
  assert.equal(nextScore(1, "ArrowUp"), 1);
});

test("Home and End jump to the lowest and highest score; other keys do nothing", () => {
  assert.equal(nextScore(2, "Home"), 1);
  assert.equal(nextScore(2, "End"), 3);
  assert.equal(nextScore(2, "Enter"), null);
  assert.equal(nextScore(2, "a"), null);
});

// --- wording ---------------------------------------------------------------

test("areas are counted in the singular and the plural, never 'area/e'", () => {
  assert.equal(areeLabel(1), "1 area");
  assert.equal(areeLabel(3), "3 aree");
  assert.equal(areeLabel(0), "0 aree");
});

test("the archive line says what is in the client's file", () => {
  assert.equal(archivedLabel(0), "Non ancora archiviata");
  assert.equal(archivedLabel(1), "1 area archiviata nel fascicolo");
  assert.equal(archivedLabel(3), "3 aree archiviate nel fascicolo");
});

test("when every area is in order the save hint says so", () => {
  const one = [areaRowView(area())];
  assert.equal(saveHint(one), "L'area è compilata: la valutazione sarà archiviata nel fascicolo del cliente.");
  const three = [0, 1, 2].map((index) => areaRowView(area({ index })));
  assert.equal(saveHint(three), "Tutte le 3 aree sono compilate: la valutazione sarà archiviata nel fascicolo del cliente.");
});

test("otherwise the save hint names each area that blocks the save, and why", () => {
  const rows = [
    areaRowView(area({ index: 0 })),
    areaRowView(area({ index: 1, nome: "", valid: false })),
    areaRowView(area({ index: 2, nome: "Uffici", valid: false })),
  ];
  assert.equal(
    saveHint(rows),
    "Prima di salvare: Area 2 (manca il nome), Area 3 «Uffici» (da correggere).",
  );
});

test("no areas, nothing to save", () => {
  assert.equal(saveHint([]), "Aggiungi almeno un'area per salvare la valutazione.");
});

test("the save confirmation counts the areas in plain Italian", () => {
  assert.deepEqual(savedMessage(1, 0), { tone: "success", text: "Valutazione salvata: 1 area archiviata." });
  assert.deepEqual(savedMessage(3, 0), { tone: "success", text: "Valutazione salvata: 3 aree archiviate." });
});

test("rows of the previous save that could not be removed are a warning, not a success", () => {
  assert.deepEqual(savedMessage(3, 1), {
    tone: "warning",
    text: "Valutazione salvata (3 aree), ma 1 riga precedente non è stata rimossa: ricarica la pagina e verifica eventuali duplicati.",
  });
  assert.equal(
    savedMessage(3, 2).text,
    "Valutazione salvata (3 aree), ma 2 righe precedenti non sono state rimosse: ricarica la pagina e verifica eventuali duplicati.",
  );
});

test("the recommended action follows the highest level, and asks for scores when there is none", () => {
  assert.match(azioneConsigliata("Basso"), /^Mantenere in efficienza/);
  assert.match(azioneConsigliata("Medio"), /^Adottare misure aggiuntive/);
  assert.match(azioneConsigliata("Alto"), /^Attivare immediatamente/);
  assert.equal(azioneConsigliata(null), "Completa i tre parametri di almeno un'area per ottenere l'azione consigliata.");
});
