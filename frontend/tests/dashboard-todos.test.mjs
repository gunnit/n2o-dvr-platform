// The dashboard's "Da fare" list (overdue visits, visits coming due, open
// surveys in one place) and its four figures.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  dashboardFigures,
  dashboardTodos,
  describeVisitDelta,
  formatVisitDate,
  portfolioStats,
  todoWindow,
} from "../src/lib/dashboard-todos.ts";

const visit = (over) => ({
  valutazione_id: over.valutazione_id ?? `v-${over.nominativo ?? over.postazione}`,
  azienda_id: "az-1",
  azienda_ragione_sociale: "ACME Meccanica",
  nominativo: "Mario Rossi",
  postazione: "Ufficio tecnico",
  data_prossima_visita: "2026-12-01",
  eta_50_plus: false,
  days_until_due: -17,
  ...over,
});
const client = (over) => ({
  id: over.id ?? over.ragione_sociale,
  ragione_sociale: "Azienda",
  survey_status: "draft",
  updated_at: "2026-12-01T10:00:00",
  ...over,
});
const none = { overdue: [], dueSoon: [], clients: [] };

// --- wording ---------------------------------------------------------------

test("a visit's distance is said in words", () => {
  assert.equal(describeVisitDelta(0), "oggi");
  assert.equal(describeVisitDelta(1), "domani");
  assert.equal(describeVisitDelta(12), "tra 12 giorni");
  assert.equal(describeVisitDelta(-1), "scaduta da 1 giorno");
  assert.equal(describeVisitDelta(-17), "scaduta da 17 giorni");
});

test("a visit's date prints as the calendar day it names, whatever the browser's time zone", () => {
  // `new Date("2026-12-01")` is midnight UTC: west of Greenwich it would
  // print as 30/11. The date is read as written instead.
  assert.equal(formatVisitDate("2026-12-01"), "01/12/2026");
  assert.equal(formatVisitDate("2026-03-09T00:00:00"), "09/03/2026");
});

test("a missing or malformed visit date prints nothing", () => {
  assert.equal(formatVisitDate(null), "");
  assert.equal(formatVisitDate(""), "");
  assert.equal(formatVisitDate("domani"), "");
});

// --- the list --------------------------------------------------------------

test("nothing to do gives an empty list", () => {
  assert.deepEqual(dashboardTodos(none), []);
});

test("an overdue visit names the worker, the client and how late it is", () => {
  const [item] = dashboardTodos({ ...none, overdue: [visit({})] });
  assert.equal(item.kind, "visit-overdue");
  assert.equal(item.tone, "danger");
  assert.equal(item.label, "Visita VDT scaduta");
  assert.equal(item.subject, "Mario Rossi");
  assert.equal(item.detail, "Postazione: Ufficio tecnico");
  assert.equal(item.aziendaName, "ACME Meccanica");
  assert.equal(item.when, "scaduta da 17 giorni");
  assert.equal(item.date, "2026-12-01");
  assert.equal(item.href, "/aziende/az-1");
});

test("a visit with no named worker is listed by its workstation, without repeating it", () => {
  const [item] = dashboardTodos({ ...none, overdue: [visit({ nominativo: null })] });
  assert.equal(item.subject, "Ufficio tecnico");
  assert.equal(item.detail, "");
});

test("the over-50 two-year cycle is kept on the row", () => {
  const [item] = dashboardTodos({ ...none, dueSoon: [visit({ eta_50_plus: true, days_until_due: 20 })] });
  assert.equal(item.detail, "Postazione: Ufficio tecnico · over 50 (biennale)");
});

test("a visit coming due is a warning, not an alarm", () => {
  const [item] = dashboardTodos({ ...none, dueSoon: [visit({ days_until_due: 20 })] });
  assert.equal(item.kind, "visit-due");
  assert.equal(item.tone, "warning");
  assert.equal(item.label, "Visita VDT in scadenza");
  assert.equal(item.when, "tra 20 giorni");
});

// A draft may already hold data: the app only changes the status when the
// survey is delivered. So the list says "to complete", never "to start".
test("surveys under way, reopened and not yet delivered are listed; delivered ones are not", () => {
  const items = dashboardTodos({
    ...none,
    clients: [
      client({ ragione_sociale: "Corso", survey_status: "in_progress" }),
      client({ ragione_sociale: "Revisione", survey_status: "in_revisione" }),
      client({ ragione_sociale: "Bozza", survey_status: "draft" }),
      client({ ragione_sociale: "Fatto", survey_status: "completed" }),
      client({ ragione_sociale: "Firmato", survey_status: "firmato" }),
    ],
  });
  assert.deepEqual(
    items.map((i) => [i.aziendaName, i.kind, i.label, i.tone]),
    [
      ["Corso", "survey-open", "Sopralluogo in corso", "info"],
      ["Revisione", "survey-open", "Sopralluogo in revisione", "info"],
      ["Bozza", "survey-draft", "Sopralluogo da completare", "neutral"],
    ],
  );
  assert.equal(items[0].href, "/aziende/Corso");
  assert.equal(items[0].subject, "Corso");
});

test("a survey saved up to a step is listed as under way, with the step it stopped at", () => {
  const [item, ...rest] = dashboardTodos({
    ...none,
    clients: [client({ ragione_sociale: "Officina Bianchi", survey_status: "step_3" })],
  });
  assert.equal(rest.length, 0);
  assert.equal(item.kind, "survey-open");
  assert.equal(item.label, "Sopralluogo in corso");
  assert.equal(item.detail, "Passo 3 di 7");
  assert.equal(item.tone, "info");
});

test("a survey with no step known has no step to show", () => {
  const items = dashboardTodos({
    ...none,
    clients: [
      client({ ragione_sociale: "In corso", survey_status: "in_progress" }),
      client({ ragione_sociale: "Bozza", survey_status: "draft" }),
    ],
  });
  assert.deepEqual(items.map((i) => i.detail), ["", ""]);
});

test("order: overdue visits, then visits coming due, then open surveys, then drafts", () => {
  const items = dashboardTodos({
    overdue: [visit({ nominativo: "Tardi", days_until_due: -3 })],
    dueSoon: [visit({ nominativo: "Presto", days_until_due: 9 })],
    clients: [
      client({ ragione_sociale: "Bozza", survey_status: "draft" }),
      client({ ragione_sociale: "Corso", survey_status: "in_progress" }),
    ],
  });
  assert.deepEqual(
    items.map((i) => i.kind),
    ["visit-overdue", "visit-due", "survey-open", "survey-draft"],
  );
});

test("the most overdue visit leads, and the soonest of those coming due", () => {
  const items = dashboardTodos({
    ...none,
    overdue: [
      visit({ nominativo: "Poco", days_until_due: -2 }),
      visit({ nominativo: "Molto", days_until_due: -40 }),
    ],
    dueSoon: [
      visit({ nominativo: "Lontano", days_until_due: 50 }),
      visit({ nominativo: "Vicino", days_until_due: 3 }),
    ],
  });
  assert.deepEqual(items.map((i) => i.subject), ["Molto", "Poco", "Vicino", "Lontano"]);
});

test("among surveys, the one touched last comes first", () => {
  const items = dashboardTodos({
    ...none,
    clients: [
      client({ ragione_sociale: "Ottobre", survey_status: "in_progress", updated_at: "2026-10-01T08:00:00" }),
      client({ ragione_sociale: "Ieri", survey_status: "in_progress", updated_at: "2026-12-17T08:00:00" }),
    ],
  });
  assert.deepEqual(items.map((i) => i.aziendaName), ["Ieri", "Ottobre"]);
});

test("every item has its own id, also two visits of one worker", () => {
  const items = dashboardTodos({
    overdue: [visit({ valutazione_id: "v1" }), visit({ valutazione_id: "v2" })],
    dueSoon: [visit({ valutazione_id: "v3", days_until_due: 5 })],
    clients: [client({ id: "c1", survey_status: "draft" })],
  });
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
});

// --- fold ------------------------------------------------------------------

const visits = (n) =>
  Array.from({ length: n }, (_, i) => visit({ nominativo: `Lavoratore ${i}`, days_until_due: -i }));
const drafts = (n) =>
  Array.from({ length: n }, (_, i) => client({ ragione_sociale: `Bozza ${i}`, survey_status: "draft" }));

test("the list opens on its first five rows", () => {
  const items = dashboardTodos({ ...none, overdue: visits(8) });
  const view = todoWindow(items, false);
  assert.equal(view.shown.length, 5);
  assert.deepEqual(view.shown, items.slice(0, 5));
  assert.equal(view.foldable, true);
  assert.equal(view.moreDrafts, 0);
});

test("a list of five rows or fewer has nothing to unfold", () => {
  const items = dashboardTodos({ ...none, overdue: visits(5) });
  assert.equal(todoWindow(items, false).foldable, false);
  assert.equal(todoWindow(items, false).shown.length, 5);
});

test("unfolded, every visit and every open survey is shown, however many", () => {
  const open = Array.from({ length: 15 }, (_, i) =>
    client({ ragione_sociale: `Aperto ${i}`, survey_status: "in_revisione" }),
  );
  const items = dashboardTodos({ ...none, overdue: visits(30), clients: open });
  const view = todoWindow(items, true);
  assert.equal(view.shown.length, 45);
  assert.equal(view.moreDrafts, 0);
});

test("unfolded, drafts stop at ten and the rest are counted, so a new portfolio does not bury the page", () => {
  const items = dashboardTodos({ ...none, overdue: visits(3), clients: drafts(25) });
  const view = todoWindow(items, true);
  assert.equal(view.shown.length, 13);
  assert.equal(view.shown.filter((i) => i.kind === "survey-draft").length, 10);
  assert.equal(view.moreDrafts, 15);
});

// --- figures ---------------------------------------------------------------

test("portfolio counts come from the clients when the KPI call has not answered", () => {
  const clients = [
    client({ ragione_sociale: "a", survey_status: "draft" }),
    client({ ragione_sociale: "b", survey_status: "in_progress" }),
    client({ ragione_sociale: "c", survey_status: "completed" }),
    client({ ragione_sociale: "d", survey_status: "firmato" }),
  ];
  assert.deepEqual(portfolioStats(clients, null), {
    total: 4,
    inProgress: 1,
    completed: 2,
    drafts: 1,
  });
});

test("the server's counts win, except 'completed', which must include signed surveys", () => {
  const clients = [
    client({ ragione_sociale: "c", survey_status: "completed" }),
    client({ ragione_sociale: "d", survey_status: "firmato" }),
  ];
  const kpis = {
    clienti_attivi: 7,
    sopralluoghi_in_corso: 3,
    // The server counter misses "firmato": the local count is the floor.
    sopralluoghi_completati: 1,
    bozze: 2,
  };
  assert.deepEqual(portfolioStats(clients, kpis), {
    total: 7,
    inProgress: 3,
    completed: 2,
    drafts: 2,
  });
  assert.equal(
    portfolioStats(clients, { ...kpis, sopralluoghi_completati: 5 }).completed,
    5,
  );
});

test("surveys saved up to a step count as under way, also when the server's count misses them", () => {
  const clients = [
    client({ ragione_sociale: "A", survey_status: "step_2" }),
    client({ ragione_sociale: "B", survey_status: "step_5" }),
    client({ ragione_sociale: "C", survey_status: "draft" }),
  ];
  assert.equal(portfolioStats(clients, null).inProgress, 2);
  assert.equal(portfolioStats(clients, null).drafts, 1);
  const server = { clienti_attivi: 3, sopralluoghi_in_corso: 0, sopralluoghi_completati: 0, bozze: 1 };
  assert.equal(portfolioStats(clients, server).inProgress, 2);
  assert.equal(portfolioStats(clients, server).drafts, 1);
});

test("four figures, the first under the tenant's own word for its companies", () => {
  const figures = dashboardFigures(
    { total: 12, inProgress: 3, completed: 7, drafts: 2 },
    "Sedi attive",
  );
  assert.deepEqual(
    figures.map((f) => [f.id, f.label, f.value]),
    [
      ["total", "Sedi attive", "12"],
      ["inProgress", "Sopralluoghi in corso", "3"],
      ["completed", "Completati", "7"],
      ["drafts", "Bozze", "2"],
    ],
  );
});

test("figure hints say what the number is waiting for, and nothing when it is zero", () => {
  const busy = dashboardFigures({ total: 12, inProgress: 3, completed: 7, drafts: 2 }, "Clienti attivi");
  assert.deepEqual(busy.map((f) => f.hint), [undefined, "da chiudere", "pronti per i documenti", "da completare"]);
  const idle = dashboardFigures({ total: 0, inProgress: 0, completed: 0, drafts: 0 }, "Clienti attivi");
  assert.deepEqual(idle.map((f) => f.hint), [undefined, undefined, undefined, undefined]);
});

test("no dashboard figure is coloured: none of them is an alarm", () => {
  const figures = dashboardFigures({ total: 1, inProgress: 1, completed: 0, drafts: 0 }, "Clienti attivi");
  assert.ok(figures.every((f) => f.tone === undefined));
});
