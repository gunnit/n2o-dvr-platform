// How many document types the app says it generates.
//
// The catalogue is `components/documents/document-types.ts`. Three sentences
// outside it state the count in words the customer reads, and each was left
// behind when the chemical-risk annex made it 18: the "Prossimi passi" card of
// a client, the in-app guide and the entry page. They are checked here against
// the catalogue, so the next document type fails this test instead of leaving
// a wrong number on a screen.
//
//   node --experimental-strip-types --test tests/document-count.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { computeNextSteps } from "../src/lib/next-steps.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// The catalogue imports icons and `@/` modules, so it is read as text: one
// `{ key: "…"` row per document type inside `documentTypes`.
const catalogue = read("../src/components/documents/document-types.ts");
const rows = catalogue.slice(
  catalogue.indexOf("export const documentTypes"),
  catalogue.indexOf("\n];", catalogue.indexOf("export const documentTypes")),
);
const TYPE_COUNT = (rows.match(/^\s*\{ key: "/gm) ?? []).length;

const IN_WORDS = {
  17: "Diciassette",
  18: "Diciotto",
  19: "Diciannove",
  20: "Venti",
  21: "Ventuno",
  22: "Ventidue",
};

test("the catalogue is read: it lists the document types", () => {
  assert.ok(TYPE_COUNT >= 18, `found ${TYPE_COUNT} document types`);
});

test("a client ready for its documents is offered the DVR Master and every other type", () => {
  const steps = computeNextSteps({
    surveyStatus: "completed",
    descrizione: "",
    ambienteIds: ["a1"],
    rischi: [],
    documenti: [],
    miglioramentoCount: null,
    generatingDocs: false,
  });
  assert.equal(
    steps.find((step) => step.id === "documenti").detail,
    `Pronto per generare DVR Master e fino a ${TYPE_COUNT - 1} altri documenti.`,
  );
});

test("the guide says how many document types the Documenti area offers", () => {
  const guide = read("../../docs/guida/GUIDA_UTENTE.md");
  const stated = guide.match(/\*\*(\d+) tipi di documento\*\*/);
  assert.ok(stated, "the guide states the number of document types");
  assert.equal(Number(stated[1]), TYPE_COUNT);
});

test("the entry page spells out the same number", () => {
  const word = IN_WORDS[TYPE_COUNT];
  assert.ok(word, `add ${TYPE_COUNT} in words to this test`);
  const page = read("../src/app/page.tsx");
  const heading = page.match(/(\S+) documenti, un&apos;unica base dati\./);
  assert.ok(heading, "the entry page has its «… documenti, un'unica base dati.» heading");
  assert.equal(heading[1], word);
});
