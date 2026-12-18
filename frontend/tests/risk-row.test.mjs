import assert from "node:assert/strict";
import test from "node:test";

import {
  indiceBarPercent,
  riskRowLabels,
  PD_VALUES,
} from "../src/components/rischi/risk-row.ts";

test("P and D go from 1 to 4", () => {
  assert.deepEqual([...PD_VALUES], [1, 2, 3, 4]);
});

test("the index bar spans the range of I = 2D + P, 3 to 12", () => {
  assert.equal(indiceBarPercent(3), 0);
  assert.equal(indiceBarPercent(12), 100);
  assert.equal(indiceBarPercent(7), 44);
});

test("the bar never leaves its track", () => {
  assert.equal(indiceBarPercent(1), 0);
  assert.equal(indiceBarPercent(20), 100);
  assert.equal(indiceBarPercent(Number.NaN), 0);
});

test("each control of a row is named after its category", () => {
  assert.deepEqual(riskRowLabels("Macchine"), {
    applicabile: "Applicabile: Macchine",
    probabilita: "Probabilità: Macchine",
    danno: "Danno: Macchine",
  });
});
