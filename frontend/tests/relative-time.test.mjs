// "Ultimo aggiornamento" in the clients table and the activity list.
import { test } from "node:test";
import assert from "node:assert/strict";

import { formatRelative } from "../src/lib/ui/relative-time.ts";

// The API sends UTC without an offset.
const NOW = Date.parse("2026-12-18T12:00:00Z");

test("a recent update reads as a distance", () => {
  assert.equal(formatRelative("2026-12-18T11:59:50", NOW), "adesso");
  assert.equal(formatRelative("2026-12-18T11:55:00", NOW), "5 min fa");
  assert.equal(formatRelative("2026-12-18T10:00:00", NOW), "2 ore fa");
  assert.equal(formatRelative("2026-12-17T12:00:00", NOW), "ieri");
  assert.equal(formatRelative("2026-12-09T12:00:00", NOW), "9 giorni fa");
});

test("a record a few seconds in the future is 'now', not a negative distance", () => {
  assert.equal(formatRelative("2026-12-18T12:00:20", NOW), "adesso");
});

test("an older date of this year is day and month", () => {
  assert.equal(formatRelative("2026-11-08T12:00:00", NOW), "08 nov");
});

test("a date of another year says which year", () => {
  assert.equal(formatRelative("2025-11-13T12:00:00", NOW), "13 nov 2025");
});

test("no date prints nothing", () => {
  assert.equal(formatRelative(null, NOW), "");
  assert.equal(formatRelative("", NOW), "");
  assert.equal(formatRelative("non una data", NOW), "");
});
