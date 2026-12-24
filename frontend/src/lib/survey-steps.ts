/**
 * The steps of the sopralluogo wizard and what its step list shows for each.
 * No React here: the wizard owns the state (current step, visited steps,
 * which steps validate), this turns it into rows.
 *
 * `required` drives the Avanti gate. Optional steps do not block the wizard
 * and count as done once the operator has been through them.
 *
 * Rischi was extracted out of the wizard on 2026-04-30: the valutazione
 * rischi is its own page at /assessments/risk/[aziendaId].
 */
import { isSurveySubmitted } from "./next-steps.ts";

export const SURVEY_STEP_LIST = [
  { key: "azienda", label: "Dati azienda", required: true },
  { key: "ambienti", label: "Ambienti", required: true },
  // Attrezzature precedes Persone since 2026-04-28 (feedback #9): equipment
  // is assigned to rooms before people are scoped, the order of a site walk.
  { key: "attrezzature", label: "Attrezzature", required: false },
  { key: "persone", label: "Persone", required: true },
  { key: "dpi_rischi", label: "DPI e rischi specifici", required: false },
  { key: "sostanze", label: "Sostanze chimiche", required: false },
  { key: "riepilogo", label: "Riepilogo", required: true },
] as const;

export const SURVEY_STEP_COUNT = SURVEY_STEP_LIST.length;

// Indices by key. Consumers (the "modifica" buttons of the riepilogo) go
// through this lookup and never hardcode an index, so a reorder of the list
// cannot route the operator to the wrong step (feedback 2026-04-29 #1).
export type SurveyStepKey = (typeof SURVEY_STEP_LIST)[number]["key"];
export const STEP_INDEX: Record<SurveyStepKey, number> = SURVEY_STEP_LIST.reduce(
  (acc, step, i) => {
    acc[step.key] = i;
    return acc;
  },
  {} as Record<SurveyStepKey, number>,
);

/** current: where the operator is. done: content in order. todo: the rest. */
export type SurveyStepState = "current" | "done" | "todo";

export interface SurveyStepRow {
  key: SurveyStepKey;
  index: number;
  /** 1-based, what the marker prints. */
  number: number;
  label: string;
  optional: boolean;
  state: SurveyStepState;
  /** The row cannot be opened. */
  disabled: boolean;
  /** Why it cannot, for the tooltip. Null when it can. */
  hint: string | null;
}

export interface SurveyStepRowsInput {
  currentStep: number;
  /** survey_status is "firmato": the wizard is held on the riepilogo. */
  isSigned: boolean;
  /** Steps opened on this browser (kept in localStorage per azienda). */
  visited: ReadonlySet<number>;
  /** Per step: required and valid, or optional and seen. */
  complete: readonly boolean[];
}

const HINT_SIGNED = "Sopralluogo firmato: apri una revisione per modificare";
const HINT_LOCKED = "Completa i passi precedenti per aprire questo passo";

export function stepRows({
  currentStep,
  isSigned,
  visited,
  complete,
}: SurveyStepRowsInput): SurveyStepRow[] {
  const last = SURVEY_STEP_COUNT - 1;
  return SURVEY_STEP_LIST.map((step, index) => {
    // A signed survey has no step "in progress": the wizard sits on the
    // riepilogo for good, and every row reads as done.
    const current = index === currentStep && !isSigned;
    const done = complete[index] === true;
    // A row opens when the operator has been there, or its content is in
    // order (a reload forgets nothing that the data can prove), or it is
    // the one on screen. Signed, only the riepilogo opens.
    const signedLock = isSigned && index !== last;
    const locked = !visited.has(index) && !done && !current;
    return {
      key: step.key,
      index,
      number: index + 1,
      label: step.label,
      optional: !step.required,
      state: current ? "current" : done ? "done" : "todo",
      disabled: signedLock || locked,
      hint: signedLock ? HINT_SIGNED : locked ? HINT_LOCKED : null,
    };
  });
}

export interface SurveyStepPosition {
  number: number;
  total: number;
  /** "Passo 2 di 7" */
  label: string;
  /** Share of the thin bar, 0 to 100. */
  percent: number;
}

export function stepPosition(currentStep: number): SurveyStepPosition {
  const total = SURVEY_STEP_COUNT;
  const number = Math.min(Math.max(Math.trunc(currentStep) + 1, 1), total);
  return {
    number,
    total,
    label: `Passo ${number} di ${total}`,
    percent: Math.round((number / total) * 100),
  };
}

/**
 * The step the wizard reports to `PUT /survey/step/N` when the operator
 * leaves `stepIndex` with "Avanti", or null when there is nothing to report.
 *
 * This is what moves a survey from "Bozza" to "In corso": the wizard saved
 * every field as it went and never said how far it got, so a survey filled
 * up to the signature still read as a draft on the dashboard and in the
 * clients list.
 *
 * Nothing is reported for a survey already handed in (its status is not a
 * step, and the server keeps it), or from the riepilogo, which has no Avanti.
 */
export function stepToReport(
  stepIndex: number,
  surveyStatus: string | null | undefined,
): number | null {
  if (isSurveySubmitted(surveyStatus)) return null;
  if (!Number.isInteger(stepIndex)) return null;
  if (stepIndex < 0 || stepIndex >= SURVEY_STEP_COUNT - 1) return null;
  return stepIndex + 1;
}
