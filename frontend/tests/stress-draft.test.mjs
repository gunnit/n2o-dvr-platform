// Stress lavoro-correlato: the checklist answers kept in the browser while the
// assessor fills them in, one draft per company and per mansione.
//
//   node --experimental-strip-types --test tests/stress-draft.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  loadStressDraft,
  stressDraftKey,
} from "../src/components/assessments/stress-draft.ts";

function storageWith(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  };
}

const ANSWERS = { "A1.1": "si", "B2.3": "no" };

test("each mansione of a company has its own draft, and so has «Generale»", () => {
  assert.equal(stressDraftKey("az-1", "Operaio"), "stress-draft-az-1-Operaio");
  assert.equal(stressDraftKey("az-1", null), "stress-draft-az-1-__generale__");
  assert.equal(stressDraftKey("az-1", undefined), "stress-draft-az-1-__generale__");
});

test("no draft: the checklist starts empty", () => {
  assert.deepEqual(loadStressDraft(storageWith(), "az-1", "Operaio"), {});
});

test("a saved draft is read back for its own mansione only", () => {
  const storage = storageWith({
    "stress-draft-az-1-Operaio": JSON.stringify(ANSWERS),
  });
  assert.deepEqual(loadStressDraft(storage, "az-1", "Operaio"), ANSWERS);
  assert.deepEqual(loadStressDraft(storage, "az-1", "Impiegato"), {});
  assert.deepEqual(loadStressDraft(storage, "az-2", "Operaio"), {});
});

test("«Generale» takes over the draft saved before drafts were per mansione", () => {
  const storage = storageWith({ "stress-draft-az-1": JSON.stringify(ANSWERS) });
  assert.deepEqual(loadStressDraft(storage, "az-1", null), ANSWERS);
  assert.equal(
    storage.map.get("stress-draft-az-1-__generale__"),
    JSON.stringify(ANSWERS),
  );
  assert.equal(storage.map.has("stress-draft-az-1"), false);
});

test("reading twice gives the same answers (React may run the first read twice)", () => {
  const storage = storageWith({ "stress-draft-az-1": JSON.stringify(ANSWERS) });
  assert.deepEqual(loadStressDraft(storage, "az-1", null), ANSWERS);
  assert.deepEqual(loadStressDraft(storage, "az-1", null), ANSWERS);
});

test("a named mansione never takes the old company-wide draft", () => {
  const storage = storageWith({ "stress-draft-az-1": JSON.stringify(ANSWERS) });
  assert.deepEqual(loadStressDraft(storage, "az-1", "Operaio"), {});
  assert.equal(storage.map.has("stress-draft-az-1"), true);
});

test("the old draft is left alone when «Generale» already has its own", () => {
  const own = { "C1.1": "no" };
  const storage = storageWith({
    "stress-draft-az-1": JSON.stringify(ANSWERS),
    "stress-draft-az-1-__generale__": JSON.stringify(own),
  });
  assert.deepEqual(loadStressDraft(storage, "az-1", null), own);
  assert.equal(storage.map.has("stress-draft-az-1"), true);
});

test("a draft that cannot be read is an empty checklist, not a crash", () => {
  assert.deepEqual(
    loadStressDraft(storageWith({ "stress-draft-az-1-Operaio": "{not json" }), "az-1", "Operaio"),
    {},
  );
  assert.deepEqual(
    loadStressDraft(storageWith({ "stress-draft-az-1-Operaio": "null" }), "az-1", "Operaio"),
    {},
  );
});

test("a browser that refuses storage gives an empty checklist", () => {
  const refusing = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {},
    removeItem() {},
  };
  assert.deepEqual(loadStressDraft(refusing, "az-1", "Operaio"), {});
  assert.deepEqual(loadStressDraft(null, "az-1", "Operaio"), {});
});
