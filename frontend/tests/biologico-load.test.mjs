// Rischio Biologico: when the screen may open, and when it may save.
//
// A save overwrites the whole saved row (agenti, DPI, level), so both answers
// are "no" until everything the save would write has really been read.
//
//   node --experimental-strip-types --test tests/biologico-load.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  biologicoReady,
  loadBiologico,
} from "../src/components/assessments/biologico/biologico-load.ts";

const ROW = {
  settore: "asilo",
  livello_rischio: "MEDIO",
  created_at: "2027-01-02T10:00:00Z",
  agenti_identificati: [{ nome: "Agente di prova" }],
  dpi_richiesti: [{ descrizione: "Guanti" }, { descrizione: "" }, {}],
};
const api = (answers) => async (path) => {
  const answer = answers[path];
  if (answer instanceof Error) throw answer;
  return answer;
};
const AZIENDA = "/api/v1/aziende/a1";
const ROWS = "/api/v1/aziende/a1/biologico-valutazioni";

test("the saved rows come back as the summary and the lists per settore", async () => {
  const loaded = await loadBiologico(
    "a1",
    api({ [AZIENDA]: { id: "a1" }, [ROWS]: [ROW] }),
  );
  assert.deepEqual(loaded.azienda, { id: "a1" });
  assert.deepEqual(loaded.summary, [
    { settore: "asilo", livello: "MEDIO", updated_at: ROW.created_at },
  ]);
  assert.deepEqual(loaded.extras, {
    asilo: { agenti: [{ nome: "Agente di prova" }], dpi: ["Guanti"] },
  });
});

test("nothing saved yet is an empty result, not an error", async () => {
  const loaded = await loadBiologico(
    "a1",
    api({ [AZIENDA]: { id: "a1" }, [ROWS]: [] }),
  );
  assert.deepEqual(loaded.summary, []);
  assert.deepEqual(loaded.extras, {});
});

test("saved rows that cannot be read fail the load, never read as none", async () => {
  await assert.rejects(
    loadBiologico(
      "a1",
      api({ [AZIENDA]: { id: "a1" }, [ROWS]: new Error("500") }),
    ),
    /500/,
  );
});

test("a company that cannot be read fails the load", async () => {
  await assert.rejects(
    loadBiologico("a1", api({ [AZIENDA]: new Error("404"), [ROWS]: [] })),
    /404/,
  );
});

const READY = {
  loading: false,
  failed: false,
  itemCount: 12,
  agenti: [],
  dpi: [],
};

test("the score can be saved once checklist and lists are there", () => {
  assert.equal(biologicoReady(READY), true);
});

test("lists the operator emptied on purpose can still be saved", () => {
  assert.equal(biologicoReady({ ...READY, agenti: [], dpi: [] }), true);
});

test("no save without the checklist, or before the lists are filled in", () => {
  assert.equal(biologicoReady({ ...READY, loading: true }), false);
  assert.equal(biologicoReady({ ...READY, failed: true }), false);
  assert.equal(biologicoReady({ ...READY, itemCount: 0 }), false);
  assert.equal(biologicoReady({ ...READY, agenti: undefined }), false);
  assert.equal(biologicoReady({ ...READY, dpi: undefined }), false);
});
