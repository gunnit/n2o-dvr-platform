// The app's type scale adds two size names Tailwind does not ship: `text-13`
// (secondary text) and `text-figure` (KPI numerals). tailwind-merge reads any
// unknown `text-*` class as a colour, so without telling it otherwise
// `cn("text-13", "text-foreground")` silently drops the size (or, in the other
// order, the colour). These tests pin the merge behaviour the UI relies on.
import { test } from "node:test";
import assert from "node:assert/strict";

import { cn } from "../src/lib/utils.ts";

test("a custom size survives next to a text colour", () => {
  assert.equal(cn("text-13", "text-foreground"), "text-13 text-foreground");
});

test("a text colour survives next to a custom size that follows it", () => {
  assert.equal(cn("text-white", "text-figure"), "text-white text-figure");
});

test("a later size replaces the custom size, as with built-in sizes", () => {
  assert.equal(cn("text-13", "text-sm"), "text-sm");
  assert.equal(cn("text-sm", "text-13"), "text-13");
  assert.equal(cn("text-figure", "text-2xl"), "text-2xl");
});

test("a later colour still replaces an earlier colour", () => {
  assert.equal(cn("text-13 text-foreground", "text-white"), "text-13 text-white");
});

test("a custom size resets an earlier line-height utility like built-in sizes do", () => {
  // Same rule tailwind-merge applies to `leading-6 text-sm`.
  assert.equal(cn("leading-6", "text-13"), "text-13");
});
