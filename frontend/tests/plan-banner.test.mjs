import assert from "node:assert/strict";
import test from "node:test";

import {
  PLAN_BANNER_SNOOZE_MS,
  isPlanBannerSnoozed,
  isPlanBannerVisible,
  planBannerKind,
} from "../src/lib/plan-banner.ts";

// The "no plan yet" prompt is a sales nudge: the sidebar already carries it on
// every page, so the banner shows on the dashboard only and stays away for a
// week once dismissed. A payment problem is different: it follows the user to
// every page until the session ends or the problem is fixed.

const NOW = Date.UTC(2026, 11, 18, 9, 0, 0);

test("an active or trialing subscription has no banner", () => {
  assert.equal(planBannerKind({ subscribed: true, status: "active" }), null);
  assert.equal(planBannerKind({ subscribed: true, status: "trialing" }), null);
});

test("a tenant without a subscription gets the no-plan prompt", () => {
  assert.equal(planBannerKind({ subscribed: false, status: null }), "no_plan");
});

test("payment trouble is told apart from a missing plan", () => {
  assert.equal(planBannerKind({ subscribed: true, status: "past_due" }), "past_due");
  assert.equal(planBannerKind({ subscribed: false, status: "canceled" }), "canceled");
});

test("the no-plan prompt shows on the dashboard only", () => {
  const base = { kind: "no_plan", snoozed: false, sessionDismissed: false };
  assert.equal(isPlanBannerVisible({ ...base, pathname: "/dashboard" }), true);
  assert.equal(isPlanBannerVisible({ ...base, pathname: "/aziende" }), false);
  assert.equal(isPlanBannerVisible({ ...base, pathname: "/assessments/risk/abc" }), false);
});

test("a dismissal snoozes the no-plan prompt for a week, then it returns", () => {
  assert.equal(isPlanBannerSnoozed(null, NOW), false);
  assert.equal(isPlanBannerSnoozed(NOW - 1000, NOW), true);
  assert.equal(isPlanBannerSnoozed(NOW - PLAN_BANNER_SNOOZE_MS + 1000, NOW), true);
  assert.equal(isPlanBannerSnoozed(NOW - PLAN_BANNER_SNOOZE_MS - 1000, NOW), false);
});

test("a snooze stamped in the future (clock change) does not hide the prompt forever", () => {
  assert.equal(isPlanBannerSnoozed(NOW + 30 * 24 * 60 * 60 * 1000, NOW), false);
});

test("an unreadable snooze stamp counts as never dismissed", () => {
  assert.equal(isPlanBannerSnoozed(Number.NaN, NOW), false);
});

test("a snoozed no-plan prompt is hidden on the dashboard too", () => {
  assert.equal(
    isPlanBannerVisible({
      kind: "no_plan",
      pathname: "/dashboard",
      snoozed: true,
      sessionDismissed: false,
    }),
    false,
  );
});

test("a payment problem shows on every page", () => {
  for (const kind of ["past_due", "canceled"]) {
    for (const pathname of ["/dashboard", "/aziende", "/documents", "/settings"]) {
      assert.equal(
        isPlanBannerVisible({ kind, pathname, snoozed: false, sessionDismissed: false }),
        true,
        `${kind} on ${pathname}`,
      );
    }
  }
});

test("a week-long snooze of the sales prompt never silences a payment problem", () => {
  assert.equal(
    isPlanBannerVisible({
      kind: "past_due",
      pathname: "/aziende",
      snoozed: true,
      sessionDismissed: false,
    }),
    true,
  );
});

test("a payment problem dismissed in this session stays hidden for the session", () => {
  assert.equal(
    isPlanBannerVisible({
      kind: "canceled",
      pathname: "/aziende",
      snoozed: false,
      sessionDismissed: true,
    }),
    false,
  );
});

test("the billing page never repeats the banner", () => {
  for (const kind of ["no_plan", "past_due", "canceled"]) {
    assert.equal(
      isPlanBannerVisible({
        kind,
        pathname: "/billing",
        snoozed: false,
        sessionDismissed: false,
      }),
      false,
    );
  }
});

test("no banner kind means no banner", () => {
  assert.equal(
    isPlanBannerVisible({
      kind: null,
      pathname: "/dashboard",
      snoozed: false,
      sessionDismissed: false,
    }),
    false,
  );
});
