// The clients table shared by Aziende, Sopralluoghi, the dashboard and the
// client pickers of Valutazioni and Documenti: search, status chips, sorting.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_CLIENT_SORT,
  ariaSortFor,
  bucketCounts,
  clientCity,
  dvrProgress,
  filterClients,
  nextClientSort,
  sortClients,
} from "../src/lib/clients-table.ts";

const row = (over) => ({
  id: over.id ?? over.ragione_sociale,
  ragione_sociale: "Azienda",
  partita_iva: null,
  codice_ateco: null,
  sede_operativa_citta: null,
  sede_legale_citta: null,
  survey_status: "draft",
  updated_at: "2026-12-01T10:00:00",
  ...over,
});
const names = (rows) => rows.map((r) => r.ragione_sociale);

// --- city ------------------------------------------------------------------

test("the city shown is the operating site, falling back to the registered office", () => {
  assert.equal(
    clientCity(row({ sede_operativa_citta: "Parma", sede_legale_citta: "Milano" })),
    "Parma",
  );
  assert.equal(clientCity(row({ sede_legale_citta: "Milano" })), "Milano");
});

test("a blank city is no city", () => {
  assert.equal(clientCity(row({ sede_operativa_citta: "  " })), null);
  assert.equal(clientCity(row({})), null);
});

// --- progress --------------------------------------------------------------

test("progress follows the survey status, delivered and signed both at 100", () => {
  assert.equal(dvrProgress("draft"), 14);
  assert.equal(dvrProgress("in_progress"), 58);
  assert.equal(dvrProgress("in_revisione"), 92);
  assert.equal(dvrProgress("completed"), 100);
  assert.equal(dvrProgress("firmato"), 100);
});

// The scale is sevenths of the wizard: a draft has its company data (step 1).
test("a survey saved up to a step shows that step out of seven", () => {
  assert.equal(dvrProgress("step_1"), 14);
  assert.equal(dvrProgress("step_3"), 43);
  assert.equal(dvrProgress("step_6"), 86);
});

test("a survey on its last step is not shown as finished before it is delivered", () => {
  assert.equal(dvrProgress("step_7"), 90);
});

test("an unknown status reads as a draft, like its badge", () => {
  for (const s of ["", null, undefined, "boh"]) {
    assert.equal(dvrProgress(s), 14, String(s));
  }
});

// --- filter ----------------------------------------------------------------

const PORTFOLIO = [
  row({ ragione_sociale: "ACME Meccanica", sede_operativa_citta: "Parma", codice_ateco: "25.62.00", partita_iva: "04567890123", survey_status: "completed" }),
  row({ ragione_sociale: "Società Alfa", sede_legale_citta: "Milano", codice_ateco: "56.10.11", survey_status: "in_progress" }),
  row({ ragione_sociale: "Beta Costruzioni", sede_operativa_citta: "Parma", survey_status: "draft" }),
  row({ ragione_sociale: "Gamma Studio", survey_status: "firmato" }),
  row({ ragione_sociale: "Delta Asilo", survey_status: "in_revisione" }),
];

test("an empty search with the 'all' chip returns every client", () => {
  assert.equal(filterClients(PORTFOLIO, "", "all").length, 5);
  assert.equal(filterClients(PORTFOLIO, "   ", "all").length, 5);
});

test("search looks at name, VAT number, ATECO code and both cities", () => {
  assert.deepEqual(names(filterClients(PORTFOLIO, "acme", "all")), ["ACME Meccanica"]);
  assert.deepEqual(names(filterClients(PORTFOLIO, "0456789", "all")), ["ACME Meccanica"]);
  assert.deepEqual(names(filterClients(PORTFOLIO, "56.10", "all")), ["Società Alfa"]);
  assert.deepEqual(names(filterClients(PORTFOLIO, "milano", "all")), ["Società Alfa"]);
  assert.deepEqual(names(filterClients(PORTFOLIO, "parma", "all")), [
    "ACME Meccanica",
    "Beta Costruzioni",
  ]);
});

test("search ignores case and accents", () => {
  assert.deepEqual(names(filterClients(PORTFOLIO, "SOCIETA", "all")), ["Società Alfa"]);
});

test("every word of the search has to match, in any field", () => {
  assert.deepEqual(names(filterClients(PORTFOLIO, "parma beta", "all")), ["Beta Costruzioni"]);
  assert.deepEqual(names(filterClients(PORTFOLIO, "parma alfa", "all")), []);
});

test("the 'completed' chip holds delivered and signed surveys", () => {
  assert.deepEqual(names(filterClients(PORTFOLIO, "", "completed")), [
    "ACME Meccanica",
    "Gamma Studio",
  ]);
});

test("chip and search combine", () => {
  assert.deepEqual(names(filterClients(PORTFOLIO, "parma", "draft")), ["Beta Costruzioni"]);
});

test("a survey saved up to a step is under the 'in progress' chip", () => {
  const rows = [
    row({ ragione_sociale: "Passo due", survey_status: "step_2" }),
    row({ ragione_sociale: "Bozza", survey_status: "draft" }),
  ];
  assert.deepEqual(names(filterClients(rows, "", "in_progress")), ["Passo due"]);
  assert.deepEqual(names(filterClients(rows, "", "draft")), ["Bozza"]);
  assert.equal(bucketCounts(rows).in_progress, 1);
  assert.equal(bucketCounts(rows).draft, 1);
});

test("chip counts cover every bucket, zero included", () => {
  assert.deepEqual(bucketCounts(PORTFOLIO), {
    all: 5,
    draft: 1,
    in_progress: 1,
    in_revisione: 1,
    completed: 2,
  });
  assert.deepEqual(bucketCounts([]), {
    all: 0,
    draft: 0,
    in_progress: 0,
    in_revisione: 0,
    completed: 0,
  });
});

// --- sort ------------------------------------------------------------------

test("the table opens on the most recently updated client", () => {
  assert.deepEqual(DEFAULT_CLIENT_SORT, { key: "aggiornamento", dir: "desc" });
  const rows = [
    row({ ragione_sociale: "Vecchia", updated_at: "2026-10-01T08:00:00" }),
    row({ ragione_sociale: "Nuova", updated_at: "2026-12-17T08:00:00" }),
    row({ ragione_sociale: "Media", updated_at: "2026-11-10T08:00:00" }),
  ];
  assert.deepEqual(names(sortClients(rows, DEFAULT_CLIENT_SORT)), ["Nuova", "Media", "Vecchia"]);
});

test("sorting returns a new array and leaves the input alone", () => {
  const rows = [row({ ragione_sociale: "B" }), row({ ragione_sociale: "A" })];
  const sorted = sortClients(rows, { key: "azienda", dir: "asc" });
  assert.notEqual(sorted, rows);
  assert.deepEqual(names(rows), ["B", "A"]);
});

test("names sort the Italian way: case and accents do not split the alphabet, numbers count", () => {
  const rows = [
    row({ ragione_sociale: "zeta" }),
    row({ ragione_sociale: "Édil Sud" }),
    row({ ragione_sociale: "alfa" }),
    row({ ragione_sociale: "Cantiere 10" }),
    row({ ragione_sociale: "Cantiere 2" }),
    row({ ragione_sociale: "Beta" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "azienda", dir: "asc" })), [
    "alfa",
    "Beta",
    "Cantiere 2",
    "Cantiere 10",
    "Édil Sud",
    "zeta",
  ]);
  assert.deepEqual(names(sortClients(rows, { key: "azienda", dir: "desc" }))[0], "zeta");
});

test("clients without a city go last, whichever way the column is sorted", () => {
  const rows = [
    row({ ragione_sociale: "Senza" }),
    row({ ragione_sociale: "Parma srl", sede_operativa_citta: "Parma" }),
    row({ ragione_sociale: "Bari srl", sede_operativa_citta: "Bari" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "citta", dir: "asc" })), ["Bari srl", "Parma srl", "Senza"]);
  assert.deepEqual(names(sortClients(rows, { key: "citta", dir: "desc" })), ["Parma srl", "Bari srl", "Senza"]);
});

test("clients without an ATECO code go last, whichever way the column is sorted", () => {
  const rows = [
    row({ ragione_sociale: "Senza" }),
    row({ ragione_sociale: "Ristorante", codice_ateco: "56.10.11" }),
    row({ ragione_sociale: "Officina", codice_ateco: "25.62.00" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "ateco", dir: "asc" })), ["Officina", "Ristorante", "Senza"]);
  assert.deepEqual(names(sortClients(rows, { key: "ateco", dir: "desc" })), ["Ristorante", "Officina", "Senza"]);
});

test("status and progress sort by how far the survey is", () => {
  const rows = [
    row({ ragione_sociale: "C", survey_status: "completed" }),
    row({ ragione_sociale: "A", survey_status: "draft" }),
    row({ ragione_sociale: "R", survey_status: "in_revisione" }),
    row({ ragione_sociale: "P", survey_status: "in_progress" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "stato", dir: "asc" })), ["A", "P", "R", "C"]);
  assert.deepEqual(names(sortClients(rows, { key: "avanzamento", dir: "desc" })), ["C", "R", "P", "A"]);
});

test("of two surveys under way, the one further along sorts ahead", () => {
  const rows = [
    row({ ragione_sociale: "Due", survey_status: "step_2" }),
    row({ ragione_sociale: "Cinque", survey_status: "step_5" }),
    row({ ragione_sociale: "Bozza", survey_status: "draft" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "avanzamento", dir: "desc" })), ["Cinque", "Due", "Bozza"]);
});

test("ties fall back to the name, A to Z, in both directions", () => {
  const rows = [
    row({ ragione_sociale: "Beta", survey_status: "draft" }),
    row({ ragione_sociale: "Alfa", survey_status: "draft" }),
    row({ ragione_sociale: "Gamma", survey_status: "completed" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "stato", dir: "asc" })), ["Alfa", "Beta", "Gamma"]);
  assert.deepEqual(names(sortClients(rows, { key: "stato", dir: "desc" })), ["Gamma", "Alfa", "Beta"]);
});

test("a client with no update date goes last when sorting by date", () => {
  const rows = [
    row({ ragione_sociale: "Mai", updated_at: null }),
    row({ ragione_sociale: "Ieri", updated_at: "2026-12-17T08:00:00" }),
    row({ ragione_sociale: "Rotta", updated_at: "non una data" }),
    row({ ragione_sociale: "Ottobre", updated_at: "2026-10-01T08:00:00" }),
  ];
  assert.deepEqual(names(sortClients(rows, { key: "aggiornamento", dir: "desc" })), ["Ieri", "Ottobre", "Mai", "Rotta"]);
  assert.deepEqual(names(sortClients(rows, { key: "aggiornamento", dir: "asc" })), ["Ottobre", "Ieri", "Mai", "Rotta"]);
});

// --- header clicks ---------------------------------------------------------

test("clicking the sorted column flips its direction", () => {
  assert.deepEqual(nextClientSort({ key: "azienda", dir: "asc" }, "azienda"), { key: "azienda", dir: "desc" });
  assert.deepEqual(nextClientSort({ key: "azienda", dir: "desc" }, "azienda"), { key: "azienda", dir: "asc" });
});

test("a text column starts A to Z, a date or progress column starts from the top", () => {
  const from = { key: "azienda", dir: "asc" };
  assert.deepEqual(nextClientSort(from, "citta"), { key: "citta", dir: "asc" });
  assert.deepEqual(nextClientSort(from, "ateco"), { key: "ateco", dir: "asc" });
  assert.deepEqual(nextClientSort(from, "stato"), { key: "stato", dir: "asc" });
  assert.deepEqual(nextClientSort(from, "avanzamento"), { key: "avanzamento", dir: "desc" });
  assert.deepEqual(nextClientSort(from, "aggiornamento"), { key: "aggiornamento", dir: "desc" });
});

test("aria-sort names the sorted column and no other", () => {
  const sort = { key: "citta", dir: "desc" };
  assert.equal(ariaSortFor(sort, "citta"), "descending");
  assert.equal(ariaSortFor({ key: "citta", dir: "asc" }, "citta"), "ascending");
  assert.equal(ariaSortFor(sort, "azienda"), "none");
});
