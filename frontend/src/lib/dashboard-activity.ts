/**
 * Dashboard, "Attività recente": what the last change to a client was, read
 * off its survey status. No React and no `@/` imports here: the unit tests
 * load this file directly.
 */

import { surveyStatusKey } from "./ui/status-map.ts";

export type ActivityTone = "ok" | "info" | "warn";

export interface Activity {
  /** The words before the relative time, e.g. "Sopralluogo aggiornato ·". */
  label: string;
  tone: ActivityTone;
}

/**
 * The status goes through `surveyStatusKey`, like every badge: a survey saved
 * up to a step ("step_N") is under way. Read raw, it fell to the default and
 * a client whose survey was being filled read as "Nuova azienda".
 */
export function activityFor(status: string | null | undefined): Activity {
  switch (surveyStatusKey(status)) {
    case "firmato":
    case "completed":
      return { label: "DVR completato ·", tone: "ok" };
    case "in_progress":
      return { label: "Sopralluogo aggiornato ·", tone: "info" };
    case "in_revisione":
      return { label: "Revisione in corso ·", tone: "warn" };
    default:
      return { label: "Nuova azienda ·", tone: "info" };
  }
}
