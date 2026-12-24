// MMC: the weight constant (CP) proposed for a worker from sex and age.
//
// The server's `/calculate/niosh-cp` is the reference. The screen shows the
// same table at once, computed here, and replaces it with the server's answer
// when that arrives for the same worker.
//
//   node --experimental-strip-types --test tests/mmc-cp.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  localNioshCp,
  resolveAutoCp,
} from "../src/components/assessments/mmc/mmc-cp.ts";

test("men: 20 kg up to 17, 25 kg from 18 to 45, 20 kg after", () => {
  assert.deepEqual(localNioshCp("M", 15), { cp: 20, fascia: "giovane" });
  assert.deepEqual(localNioshCp("M", 17), { cp: 20, fascia: "giovane" });
  assert.deepEqual(localNioshCp("M", 18), { cp: 25, fascia: "adulto" });
  assert.deepEqual(localNioshCp("M", 45), { cp: 25, fascia: "adulto" });
  assert.deepEqual(localNioshCp("M", 46), { cp: 20, fascia: "anziano" });
  assert.deepEqual(localNioshCp("M", 70), { cp: 20, fascia: "anziano" });
});

test("women: 15 kg up to 17, 20 kg from 18 to 45, 15 kg after", () => {
  assert.deepEqual(localNioshCp("F", 15), { cp: 15, fascia: "giovane" });
  assert.deepEqual(localNioshCp("F", 17), { cp: 15, fascia: "giovane" });
  assert.deepEqual(localNioshCp("F", 18), { cp: 20, fascia: "adulto" });
  assert.deepEqual(localNioshCp("F", 45), { cp: 20, fascia: "adulto" });
  assert.deepEqual(localNioshCp("F", 46), { cp: 15, fascia: "anziano" });
});

test("no proposal without a sex, without an age, or under 15", () => {
  assert.equal(localNioshCp(undefined, 30), null);
  assert.equal(localNioshCp("", 30), null);
  assert.equal(localNioshCp("M", undefined), null);
  assert.equal(localNioshCp("M", Number.NaN), null);
  assert.equal(localNioshCp("M", 0), null);
  assert.equal(localNioshCp("F", 14), null);
});

test("until the server answers, the proposal is the local one", () => {
  const local = localNioshCp("M", 30);
  assert.deepEqual(resolveAutoCp(local, null, "M", 30), local);
});

test("the server's answer for this worker replaces the local one", () => {
  const server = { sesso: "M", eta: 30, cp: 23, fascia: "adulto" };
  assert.deepEqual(resolveAutoCp(localNioshCp("M", 30), server, "M", 30), {
    cp: 23,
    fascia: "adulto",
  });
});

test("an answer for another sex or age is not used", () => {
  const server = { sesso: "M", eta: 30, cp: 23, fascia: "adulto" };
  assert.deepEqual(
    resolveAutoCp(localNioshCp("F", 30), server, "F", 30),
    localNioshCp("F", 30),
  );
  assert.deepEqual(
    resolveAutoCp(localNioshCp("M", 50), server, "M", 50),
    localNioshCp("M", 50),
  );
});

test("no proposal for an incomplete worker, whatever the server said before", () => {
  const server = { sesso: "M", eta: 30, cp: 23, fascia: "adulto" };
  assert.equal(resolveAutoCp(null, server, "M", Number.NaN), null);
});
