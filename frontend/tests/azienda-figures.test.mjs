import { test } from "node:test";
import assert from "node:assert/strict";

import { clientFigures } from "../src/lib/azienda-figures.ts";

const base = {
  persone: 0,
  ambienti: 0,
  attrezzature: 0,
  rischi: [],
  documenti: 0,
  dipendentiDichiarati: null,
  metraturaTotale: null,
};

const byId = (figures) => Object.fromEntries(figures.map((f) => [f.id, f]));

test("the strip always holds the same six figures, in the same order", () => {
  assert.deepEqual(
    clientFigures(base).map((f) => f.id),
    ["persone", "ambienti", "attrezzature", "rischi", "critici", "documenti"],
  );
});

test("counts are shown as they are, zero included", () => {
  const f = byId(
    clientFigures({ ...base, persone: 12, ambienti: 4, attrezzature: 9, documenti: 3 }),
  );
  assert.equal(f.persone.value, "12");
  assert.equal(f.ambienti.value, "4");
  assert.equal(f.attrezzature.value, "9");
  assert.equal(f.documenti.value, "3");
  assert.equal(byId(clientFigures(base)).persone.value, "0");
});

test("declared headcount and floor area ride along as hints when known", () => {
  const f = byId(
    clientFigures({ ...base, dipendentiDichiarati: 15, metraturaTotale: 820 }),
  );
  assert.equal(f.persone.hint, "15 dichiarati");
  assert.equal(f.ambienti.hint, "820 mq totali");
});

test("no hint is invented when headcount and floor area are unknown", () => {
  const f = byId(clientFigures(base));
  assert.equal(f.persone.hint, undefined);
  assert.equal(f.ambienti.hint, undefined);
});

test("a declared headcount of zero is still a known value", () => {
  assert.equal(
    byId(clientFigures({ ...base, dipendentiDichiarati: 0 })).persone.hint,
    "0 dichiarati",
  );
});

test("applicable risks are counted out of every assessed row", () => {
  const rischi = [
    { applicabile: true, livello_rischio: "MODESTO" },
    { applicabile: true, livello_rischio: "ACCETTABILE" },
    { applicabile: false, livello_rischio: null },
  ];
  const f = byId(clientFigures({ ...base, rischi }));
  assert.equal(f.rischi.value, "2");
  assert.equal(f.rischi.hint, "su 3 valutati");
});

test("with no risk rows the applicable figure carries no hint", () => {
  assert.equal(byId(clientFigures(base)).rischi.hint, undefined);
});

test("critical risks are the applicable GRAVE and GRAVISSIMO ones, with their share", () => {
  const rischi = [
    { applicabile: true, livello_rischio: "GRAVE" },
    { applicabile: true, livello_rischio: "GRAVISSIMO" },
    { applicabile: true, livello_rischio: "MODESTO" },
    { applicabile: true, livello_rischio: "ACCETTABILE" },
    // Not applicable: a level left over from an earlier assessment must not count.
    { applicabile: false, livello_rischio: "GRAVISSIMO" },
  ];
  const f = byId(clientFigures({ ...base, rischi }));
  assert.equal(f.critici.value, "2");
  assert.equal(f.critici.hint, "50% dei rischi applicabili");
  assert.equal(f.critici.tone, "danger");
});

test("no critical risks reads as reassurance, not as an alarm", () => {
  const rischi = [{ applicabile: true, livello_rischio: "MODESTO" }];
  const f = byId(clientFigures({ ...base, rischi }));
  assert.equal(f.critici.value, "0");
  assert.equal(f.critici.hint, "Nessun rischio elevato");
  assert.equal(f.critici.tone, undefined);
});

test("the share is rounded to a whole percent", () => {
  const rischi = [
    { applicabile: true, livello_rischio: "GRAVE" },
    { applicabile: true, livello_rischio: "MODESTO" },
    { applicabile: true, livello_rischio: "MODESTO" },
  ];
  assert.equal(
    byId(clientFigures({ ...base, rischi })).critici.hint,
    "33% dei rischi applicabili",
  );
});
