import assert from "node:assert/strict";
import test from "node:test";

import { dashboardStatus } from "../src/lib/dashboard-status.ts";

// The pill beside "Dashboard" used to read only the open sopralluoghi, so it
// said "Tutto sotto controllo" right above a list of overdue medical visits
// (layout audit, 18 Dec 2026). It now reads the surveillance alerts too, and
// says nothing at all until it knows.

const ready = (overdue, dueSoon = 0) => ({ state: "ready", overdue, dueSoon });

test("overdue surveillance visits ask for attention even with no open sopralluogo", () => {
  assert.deepEqual(dashboardStatus({ openSurveys: 0, alerts: ready(2) }), {
    tone: "danger",
    label: "Attenzione richiesta",
  });
});

test("an open sopralluogo still asks for attention", () => {
  assert.deepEqual(dashboardStatus({ openSurveys: 1, alerts: ready(0) }), {
    tone: "danger",
    label: "Attenzione richiesta",
  });
});

test("nothing open and nothing overdue reads as under control", () => {
  assert.deepEqual(dashboardStatus({ openSurveys: 0, alerts: ready(0) }), {
    tone: "ok",
    label: "Tutto sotto controllo",
  });
});

test("visits that are only coming due do not raise the alarm", () => {
  assert.equal(dashboardStatus({ openSurveys: 0, alerts: ready(0, 3) })?.tone, "ok");
});

test("while the alerts are loading it does not claim everything is fine", () => {
  assert.equal(dashboardStatus({ openSurveys: 0, alerts: { state: "loading" } }), null);
});

test("when the alerts cannot be read it does not claim everything is fine", () => {
  assert.equal(dashboardStatus({ openSurveys: 0, alerts: { state: "error" } }), null);
});

test("a known problem is reported without waiting for the alerts", () => {
  assert.equal(
    dashboardStatus({ openSurveys: 2, alerts: { state: "loading" } })?.tone,
    "danger",
  );
  assert.equal(
    dashboardStatus({ openSurveys: 2, alerts: { state: "error" } })?.tone,
    "danger",
  );
});
