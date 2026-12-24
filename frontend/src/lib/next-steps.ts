/**
 * "Prossimi passi" on the client page, as data.
 *
 * The panel used to compute its steps inside the component, with the click
 * handlers baked in. The page now folds the panel to one line that names the
 * next step, so the same answer is needed in two places and has to be
 * testable: this module holds the rules, the component holds the markup.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */

export type StepStatus = "done" | "todo" | "warning" | "blocked";

/** What a step's button does. The component maps each to a handler. */
export type StepAction =
  | "resume-survey"
  | "open-descrizione"
  | "open-rischi"
  | "edit-rischi"
  | "open-miglioramento"
  | "open-assessments"
  | "generate-docs"
  | "open-documenti";

export interface NextStep {
  id:
    | "sopralluogo"
    | "descrizione"
    | "valuta-rischi"
    | "miglioramento"
    | "valutazioni"
    | "documenti";
  status: StepStatus;
  title: string;
  detail: string;
  /**
   * An optional step is shown in the list but is not counted and is never
   * "the next step": it can never be ticked off, so counting it kept the
   * progress bar short of full for good.
   */
  optional?: true;
  cta?: { label: string; action: StepAction; primary?: boolean };
}

export interface NextStepsInput {
  surveyStatus: string | null | undefined;
  descrizione: string | null | undefined;
  /** Ids of the client's environments. */
  ambienteIds: readonly string[];
  rischi: readonly {
    ambiente_id: string;
    applicabile: boolean;
    probabilita_p: number | null;
    danno_d: number | null;
  }[];
  documenti: readonly { status: string; stale_snapshot?: boolean | null }[];
  /** Rows in the improvement plan; null while it is still loading. */
  miglioramentoCount: number | null;
  generatingDocs: boolean;
}

const DOWNLOADABLE = new Set(["completed", "ready", "pronto"]);
const SURVEY_DELIVERED = new Set(["completed", "firmato"]);
/** Mirrors `_SURVEY_SUBMITTED_STATUSES` in backend/app/api/v1/documents.py. */
const SURVEY_SUBMITTED = new Set(["completed", "firmato", "in_revisione"]);

/**
 * True once the survey has been submitted at least once, which is what the
 * server asks for before it generates documents. A survey reopened for
 * revision still counts: the panel used to show "Bloccato" there while the
 * API (and the header button) allowed the generation.
 */
export function isSurveySubmitted(status: string | null | undefined): boolean {
  return SURVEY_SUBMITTED.has((status ?? "").toLowerCase());
}

export function computeNextSteps(input: NextStepsInput): NextStep[] {
  const status = (input.surveyStatus ?? "").toLowerCase();
  const surveyDelivered = SURVEY_DELIVERED.has(status);
  const hasDescrizione = (input.descrizione ?? "").trim().length > 0;
  const applicableRisks = input.rischi.filter((r) => r.applicabile);
  const docsCompleted = input.documenti.filter((d) => DOWNLOADABLE.has(d.status));
  const docsStale = input.documenti.filter((d) => d.stale_snapshot);
  // Measures are at the discretion of whoever drafts the DVR (feedback
  // 2026-05-18), so only the survey gates the generation.
  const docsBlocked = !isSurveySubmitted(status);

  const steps: NextStep[] = [];

  steps.push({
    id: "sopralluogo",
    status: surveyDelivered ? "done" : "todo",
    title: "Sopralluogo",
    detail: surveyDelivered
      ? "Dati anagrafici, ambienti, persone e attrezzature consegnati."
      : "Compila ambienti, persone, attrezzature e rischi sul cantiere.",
    cta: surveyDelivered
      ? undefined
      : { label: "Riprendi sopralluogo", action: "resume-survey", primary: true },
  });

  steps.push({
    id: "descrizione",
    status: hasDescrizione ? "done" : "todo",
    title: "Descrizione attività",
    detail: hasDescrizione
      ? "Compilata e pronta per il DVR."
      : "Genera con AI da visura camerale o scrivi manualmente.",
    cta: hasDescrizione
      ? undefined
      : { label: "Apri", action: "open-descrizione" },
  });

  // Risk assessment: done when every environment has at least one risk with
  // both P and D, a warning when only some have.
  if (surveyDelivered) {
    const evaluated = new Set(
      input.rischi
        .filter((r) => r.probabilita_p != null && r.danno_d != null)
        .map((r) => r.ambiente_id),
    );
    const allEvaluated =
      input.ambienteIds.length > 0 && evaluated.size >= input.ambienteIds.length;
    steps.push({
      id: "valuta-rischi",
      status: allEvaluated ? "done" : evaluated.size > 0 ? "warning" : "todo",
      title: "Valutazione Rischi",
      detail: "Valutare i rischi presenti all'interno dell'azienda",
      cta: {
        label: allEvaluated ? "Rivedi rischi" : "Apri valutazione",
        action: allEvaluated ? "edit-rischi" : "open-rischi",
        primary: !allEvaluated,
      },
    });
  }

  // Improvement plan: needs something to derive measures from, and a loaded
  // count, so the panel never says "todo" before it knows.
  if (applicableRisks.length > 0 && input.miglioramentoCount !== null) {
    const n = input.miglioramentoCount;
    const hasMisure = n > 0;
    steps.push({
      id: "miglioramento",
      status: hasMisure ? "done" : "todo",
      title: "Piano di Miglioramento",
      detail: hasMisure
        ? `${n} ${n === 1 ? "misura" : "misure"} nel Programma di Miglioramento (DVR §4.1).`
        : "Genera con AI o aggiungi manualmente le misure di prevenzione per ogni pericolo valutato.",
      cta: {
        label: hasMisure ? "Apri piano" : "Apri e genera",
        action: "open-miglioramento",
        primary: !hasMisure,
      },
    });
  }

  // Specialist assessments: a pointer, not a task. Applicability is not known
  // on the client, so the step cannot be completed and is marked optional.
  if (surveyDelivered) {
    steps.push({
      id: "valutazioni",
      status: "todo",
      optional: true,
      title: "Valutazioni specialistiche",
      detail:
        "Verifica MMC, VDT, Stress, Incendio, Microclima, Biologico, Gestanti — solo se applicabili.",
      cta: { label: "Apri valutazioni", action: "open-assessments" },
    });
  }

  let documenti: Pick<NextStep, "status" | "detail" | "cta">;
  if (docsBlocked) {
    documenti = {
      status: "blocked",
      detail: "Disponibile dopo la firma del sopralluogo.",
    };
  } else if (docsCompleted.length === 0) {
    documenti = {
      status: "todo",
      // The count is checked against the catalogue in
      // `tests/document-count.test.mjs`: 18 types, the DVR Master and 17 more.
      detail: "Pronto per generare DVR Master e fino a 17 altri documenti.",
      cta: {
        label: input.generatingDocs ? "Avvio in corso..." : "Genera documenti",
        action: "generate-docs",
        primary: true,
      },
    };
  } else if (docsStale.length > 0) {
    const n = docsStale.length;
    documenti = {
      status: "warning",
      detail: `${n} ${n === 1 ? "documento" : "documenti"} da rigenerare: il sopralluogo è stato modificato dopo l'ultima generazione.`,
      cta: { label: "Apri documenti", action: "open-documenti" },
    };
  } else {
    const n = docsCompleted.length;
    documenti = {
      status: "done",
      detail: `${n} ${n === 1 ? "documento pronto" : "documenti pronti"} al download.`,
      cta: { label: "Apri documenti", action: "open-documenti" },
    };
  }
  steps.push({ id: "documenti", title: "Documenti", ...documenti });

  return steps;
}

export interface NextStepsSummary {
  /** Required steps completed. */
  done: number;
  /** Required steps in all. */
  total: number;
  /** The first required step still open; null when there is none to act on. */
  next: NextStep | null;
  /**
   * The button to show beside the next step on the folded line. Null when the
   * step has none, or when the page header right above already holds that very
   * action: a second "Genera documenti" a few pixels under the first is noise.
   */
  nextCta: NonNullable<NextStep["cta"]> | null;
  allDone: boolean;
}

/** Actions the client page header offers on its own. */
const HEADER_ACTIONS: ReadonlySet<StepAction> = new Set([
  "resume-survey",
  "generate-docs",
]);

/** What the folded "Prossimi passi" line says. */
export function summarizeNextSteps(steps: readonly NextStep[]): NextStepsSummary {
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.status === "done").length;
  const next =
    required.find((s) => s.status === "todo" || s.status === "warning") ?? null;
  const cta = next?.cta;
  return {
    done,
    total: required.length,
    next,
    nextCta: cta && !HEADER_ACTIONS.has(cta.action) ? cta : null,
    allDone: required.length > 0 && done === required.length,
  };
}
