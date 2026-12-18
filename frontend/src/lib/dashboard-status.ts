/**
 * The status pill beside the "Dashboard" title.
 *
 * It answers one question: is there something the operator has to act on?
 * Two things count today: a sopralluogo left open, and a health-surveillance
 * visit that is already overdue. Visits that are only coming due are listed
 * on the page but do not turn the pill red.
 *
 * The alerts arrive from their own request. Until they are in (or if they
 * fail) the pill may still report a problem it already knows about, but it
 * never says "all good" on partial information: it returns null and the page
 * shows no pill.
 */

export type SurveillanceAlertsState =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; overdue: number; dueSoon: number };

export type DashboardStatus = {
  tone: "danger" | "ok";
  label: string;
};

export function dashboardStatus({
  openSurveys,
  alerts,
}: {
  openSurveys: number;
  alerts: SurveillanceAlertsState;
}): DashboardStatus | null {
  const overdue = alerts.state === "ready" ? alerts.overdue : 0;
  if (openSurveys > 0 || overdue > 0) {
    return { tone: "danger", label: "Attenzione richiesta" };
  }
  if (alerts.state !== "ready") return null;
  return { tone: "ok", label: "Tutto sotto controllo" };
}
