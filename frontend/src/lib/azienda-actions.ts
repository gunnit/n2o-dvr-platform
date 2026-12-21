/**
 * The client page header shows two actions: the survey and the document
 * batch. Exactly one is the primary (filled) button, and it is always one
 * that works: a disabled primary next to the real next action is a dead end.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */
import { isSurveySubmitted } from "./next-steps.ts";

export type SurveyStage = "start" | "resume" | "review";

export function surveyStage(status: string | null | undefined): SurveyStage {
  const s = (status ?? "").toLowerCase();
  if (s === "completed" || s === "firmato") return "review";
  if (s === "in_progress" || s === "in_revisione" || s.startsWith("step_")) {
    return "resume";
  }
  return "start";
}

const SURVEY_LABEL: Record<SurveyStage, string> = {
  start: "Inizia sopralluogo",
  resume: "Riprendi sopralluogo",
  review: "Apri sopralluogo",
};

export interface ClientHeaderActions {
  primary: "survey" | "generate";
  surveyLabel: string;
  /** The server refuses a batch until the survey has been submitted once. */
  generateBlocked: boolean;
  /** Why the documents button is disabled; undefined when it is not. */
  generateHint: string | undefined;
}

export function clientHeaderActions(
  status: string | null | undefined,
): ClientHeaderActions {
  const generateBlocked = !isSurveySubmitted(status);
  return {
    primary: generateBlocked ? "survey" : "generate",
    surveyLabel: SURVEY_LABEL[surveyStage(status)],
    generateBlocked,
    generateHint: generateBlocked
      ? "Completa e firma il sopralluogo prima di generare i documenti"
      : undefined,
  };
}
