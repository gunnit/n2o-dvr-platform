/**
 * When the subscription banner shows (MB-5).
 *
 * Two different messages share the banner, and they deserve different reach:
 *
 * - "No plan yet" is a sales prompt. The sidebar's plan card already says it
 *   on every page, so the banner repeats it on the dashboard only, and a
 *   dismissal is remembered for a week.
 * - A payment problem (`past_due`, `canceled`) is something the tenant has to
 *   act on, so it follows them to every page. Dismissing it lasts for the
 *   browser session, as it always did.
 *
 * Kept free of React and storage so the rule can be unit-tested.
 */

export type PlanBannerKind = "no_plan" | "past_due" | "canceled";

export const PLAN_BANNER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export function planBannerKind(entitlements: {
  subscribed: boolean;
  status: string | null;
}): PlanBannerKind | null {
  const { subscribed, status } = entitlements;
  if (subscribed && (status === "active" || status === "trialing")) return null;
  if (status === "canceled") return "canceled";
  if (status === "past_due") return "past_due";
  return "no_plan";
}

/** True while a "no plan" dismissal is still inside its week. */
export function isPlanBannerSnoozed(snoozedAt: number | null, now: number): boolean {
  if (snoozedAt === null || !Number.isFinite(snoozedAt)) return false;
  const elapsed = now - snoozedAt;
  // A stamp from the future (clock moved back) must not hide it for good.
  return elapsed >= 0 && elapsed < PLAN_BANNER_SNOOZE_MS;
}

export function isPlanBannerVisible({
  kind,
  pathname,
  snoozed,
  sessionDismissed,
}: {
  kind: PlanBannerKind | null;
  pathname: string | null | undefined;
  /** The "no plan" prompt was dismissed less than a week ago. */
  snoozed: boolean;
  /** A payment-problem banner was closed in this browser session. */
  sessionDismissed: boolean;
}): boolean {
  if (!kind) return false;
  // `/billing` already states all of this, in more detail and with the plan
  // picker right underneath. Repeating it above the page is noise.
  if (pathname?.startsWith("/billing")) return false;
  if (kind === "no_plan") return pathname === "/dashboard" && !snoozed;
  return !sessionDismissed;
}
