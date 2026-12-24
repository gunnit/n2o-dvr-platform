// Rischio incendio: the recommended measures of the three levels, loaded once
// for the whole screen. Every area reads the same lists, so that a change of
// level needs no new request and a selection can be checked against all of
// them.
//
//   node --experimental-strip-types --test tests/fire-measures-store.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { createFireMeasuresStore } from "../src/components/assessments/incendio/fire-measures-store.ts";

const LISTS = {
  Basso: ["Estintori portatili"],
  Medio: ["Rilevazione fumi", "Squadra antincendio"],
  Alto: ["Impianto sprinkler"],
};

test("nothing is loaded, and nothing has failed, before the first request", () => {
  const store = createFireMeasuresStore(async (livello) => LISTS[livello]);
  assert.deepEqual(store.getSnapshot(), { byLevel: null, error: null });
});

test("loads the list of each level", async () => {
  const store = createFireMeasuresStore(async (livello) => LISTS[livello]);
  await store.load();
  assert.deepEqual(store.getSnapshot(), { byLevel: LISTS, error: null });
});

test("asks the server once, however many areas ask the store", async () => {
  const asked = [];
  const store = createFireMeasuresStore(async (livello) => {
    asked.push(livello);
    return LISTS[livello];
  });
  await Promise.all([store.load(), store.load(), store.load()]);
  await store.load();
  assert.deepEqual(asked.sort(), ["Alto", "Basso", "Medio"]);
});

test("tells its subscribers when the lists arrive, and stops when they leave", async () => {
  const store = createFireMeasuresStore(async (livello) => LISTS[livello]);
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });
  await store.load();
  assert.ok(calls >= 1, "a subscriber hears about the loaded lists");
  const heard = calls;
  unsubscribe();
  await store.load();
  assert.equal(calls, heard);
});

test("the snapshot is the same object until something changes", async () => {
  // React compares snapshots by identity and re-renders in a loop otherwise.
  const store = createFireMeasuresStore(async (livello) => LISTS[livello]);
  assert.equal(store.getSnapshot(), store.getSnapshot());
  await store.load();
  const loaded = store.getSnapshot();
  await store.load();
  assert.equal(store.getSnapshot(), loaded);
});

test("a failed request is reported with its message and leaves no lists", async () => {
  const store = createFireMeasuresStore(async () => {
    throw new Error("Errore 500");
  });
  await store.load();
  assert.deepEqual(store.getSnapshot(), { byLevel: null, error: "Errore 500" });
});

test("one failing level fails the whole load: half a catalogue cannot check a selection", async () => {
  const store = createFireMeasuresStore(async (livello) => {
    if (livello === "Alto") throw new Error("Errore 503");
    return LISTS[livello];
  });
  await store.load();
  assert.deepEqual(store.getSnapshot(), { byLevel: null, error: "Errore 503" });
});

test("a failure without a message gets one the assessor can read", async () => {
  const store = createFireMeasuresStore(async () => {
    throw "boom";
  });
  await store.load();
  assert.equal(
    store.getSnapshot().error,
    "Impossibile caricare le misure consigliate",
  );
});

test("a failure is not kept: the next request tries again and clears the error", async () => {
  let fail = true;
  const store = createFireMeasuresStore(async (livello) => {
    if (fail) throw new Error("Errore 500");
    return LISTS[livello];
  });
  await store.load();
  fail = false;
  await store.load();
  assert.deepEqual(store.getSnapshot(), { byLevel: LISTS, error: null });
});

test("while a retry is on its way the old error is gone, so the screen says it is loading", async () => {
  const waiting = [];
  let fail = true;
  const store = createFireMeasuresStore(async (livello) => {
    if (fail) throw new Error("Errore 500");
    await new Promise((resolve) => waiting.push(resolve));
    return LISTS[livello];
  });
  await store.load();
  fail = false;
  const retry = store.load();
  assert.deepEqual(store.getSnapshot(), { byLevel: null, error: null });
  for (const release of waiting) release();
  await retry;
  assert.deepEqual(store.getSnapshot(), { byLevel: LISTS, error: null });
});
