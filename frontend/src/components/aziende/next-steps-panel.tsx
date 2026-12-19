"use client";

import { useId, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  Lock,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  computeNextSteps,
  summarizeNextSteps,
  type NextStep,
  type StepAction,
  type StepStatus,
} from "@/lib/next-steps";
import { TONE_CHIP } from "@/lib/ui/tones";
import { cn } from "@/lib/utils";
import type {
  Ambiente,
  Azienda,
  DocumentoGenerato,
  ValutazioneRischio,
} from "@/types";

const STATUS_META: Record<
  StepStatus,
  { icon: typeof Circle; iconClass: string; pill: string; label: string }
> = {
  done: {
    icon: CheckCircle2,
    iconClass: "text-success",
    pill: TONE_CHIP.success,
    label: "Completato",
  },
  todo: {
    icon: Circle,
    iconClass: "text-muted-foreground",
    pill: TONE_CHIP.info,
    label: "Da fare",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-warning",
    pill: TONE_CHIP.warning,
    label: "Attenzione",
  },
  blocked: {
    icon: Lock,
    iconClass: "text-muted-foreground",
    pill: TONE_CHIP.neutral,
    label: "Bloccato",
  },
};

export type NextStepsCallbacks = {
  onResumeSurvey: () => void;
  onOpenDescrizione: () => void;
  onOpenRischi: () => void;
  // Always navigates to the standalone /assessments/risk/[id] editor.
  // Distinct from onOpenRischi which may switch the parent tab.
  onEditRischi: () => void;
  onOpenAssessments: () => void;
  onOpenMiglioramento: () => void;
  onOpenDocumenti: () => void;
  onGenerateDocs: () => void;
  generatingDocs: boolean;
};

/**
 * "Prossimi passi", folded to one line.
 *
 * The panel used to list every step, open, above the tabs: 370px of the first
 * screen on a desktop and two full screens on a phone, most of it steps already
 * done. Folded, it says how far the fascicolo is and names the one step that is
 * next; the full list is one click away and unchanged.
 *
 * Which steps exist, which is next and which button the folded line shows are
 * decided in `lib/next-steps.ts` (unit-tested); this file is markup.
 */
export function NextStepsPanel({
  azienda,
  ambienti = [],
  rischi,
  documenti,
  miglioramentoCount,
  callbacks,
}: {
  azienda: Azienda;
  // Environments belonging to the azienda. Drives the Valutazione Rischi
  // step: "done" when every ambiente has at least one risk with P and D set.
  ambienti?: Ambiente[];
  rischi: ValutazioneRischio[];
  documenti: DocumentoGenerato[];
  // Count of rows in the misure_miglioramento table for the azienda. Null
  // means not loaded yet: the step is left out rather than shown as "todo".
  miglioramentoCount: number | null;
  callbacks: NextStepsCallbacks;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  const steps = computeNextSteps({
    surveyStatus: azienda.survey_status,
    descrizione: azienda.descrizione_attivita,
    ambienteIds: ambienti.map((a) => a.id),
    rischi,
    documenti,
    miglioramentoCount,
    generatingDocs: callbacks.generatingDocs,
  });
  const summary = summarizeNextSteps(steps);
  const progress =
    summary.total > 0 ? Math.round((summary.done / summary.total) * 100) : 0;

  const run: Record<StepAction, () => void> = {
    "resume-survey": callbacks.onResumeSurvey,
    "open-descrizione": callbacks.onOpenDescrizione,
    "open-rischi": callbacks.onOpenRischi,
    "edit-rischi": callbacks.onEditRischi,
    "open-miglioramento": callbacks.onOpenMiglioramento,
    "open-assessments": callbacks.onOpenAssessments,
    "generate-docs": callbacks.onGenerateDocs,
    "open-documenti": callbacks.onOpenDocumenti,
  };

  return (
    <section
      aria-label="Prossimi passi"
      className="rounded-md border border-border bg-white"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 p-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-3.5"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
            strokeWidth={2}
          />
          <span className="text-sm font-semibold text-foreground">
            Prossimi passi
          </span>
          <span className="tnum text-13 text-muted-foreground">
            {summary.done} di {summary.total} completati
          </span>
          <span
            aria-hidden
            className="hidden h-1 w-20 overflow-hidden rounded-full bg-muted sm:block"
          >
            <span
              className="block h-full bg-primary transition-all"
              style={{ width: `${progress}%` }}
            />
          </span>
          {summary.allDone ? (
            <span className="inline-flex items-center gap-1.5 text-13 font-medium text-success">
              <CheckCircle2 aria-hidden className="h-4 w-4" strokeWidth={2} />
              Tutti i passi completati
            </span>
          ) : (
            summary.next && (
              <span className="min-w-0 text-13 text-muted-foreground">
                Prossimo:{" "}
                <span className="font-medium text-foreground">
                  {summary.next.title}
                </span>
              </span>
            )
          )}
        </button>
        {/* Folded only: once the list is open the step's own row has the
            button, and two of them a few lines apart is one too many. */}
        {!open && summary.nextCta && (
          <Button
            type="button"
            variant="outline"
            className="mr-1 shrink-0"
            onClick={run[summary.nextCta.action]}
          >
            {summary.nextCta.label}
            <ArrowRight aria-hidden strokeWidth={2} />
          </Button>
        )}
      </div>
      {/* Kept in the DOM and hidden, so `aria-controls` always points at
          something and opening it does not shift focus. */}
      <ol
        id={listId}
        hidden={!open}
        className="divide-y divide-border border-t border-border"
      >
        {steps.map((step, idx) => (
          <StepRow
            key={step.id}
            step={step}
            index={idx + 1}
            isNext={step.id === summary.next?.id}
            onAction={step.cta ? run[step.cta.action] : undefined}
          />
        ))}
      </ol>
    </section>
  );
}

function StepRow({
  step,
  index,
  isNext,
  onAction,
}: {
  step: NextStep;
  index: number;
  /** The one step whose button is filled: one primary per panel. */
  isNext: boolean;
  onAction: (() => void) | undefined;
}) {
  const meta = STATUS_META[step.status];
  const Icon = meta.icon;

  return (
    // `min-w-[12rem]` on the copy: the button is `shrink-0`, and without a
    // floor the text column shrank to a ribbon one or two characters wide on a
    // phone. With it the button wraps beneath the copy instead.
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
      <span className="tnum w-4 shrink-0 text-13 font-medium text-muted-foreground">
        {index}
      </span>
      <Icon
        aria-hidden
        className={cn("h-4 w-4 shrink-0", meta.iconClass)}
        strokeWidth={2}
      />
      <div className="min-w-[12rem] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "text-sm font-medium",
              step.status === "done" || step.status === "blocked"
                ? "text-muted-foreground"
                : "text-foreground",
            )}
          >
            {step.title}
          </span>
          {/* "Da fare" is the default state and says nothing a missing tick
              does not; an optional step says so instead. */}
          {step.optional ? (
            <span
              className={cn(
                "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium",
                TONE_CHIP.neutral,
              )}
            >
              Se applicabili
            </span>
          ) : (
            step.status !== "todo" && (
              <span
                className={cn(
                  "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium",
                  meta.pill,
                )}
              >
                {meta.label}
              </span>
            )
          )}
        </div>
        <p className="mt-0.5 text-13 text-muted-foreground">{step.detail}</p>
      </div>
      {step.cta && onAction && (
        <Button
          type="button"
          variant={isNext ? "default" : "outline"}
          className="shrink-0"
          onClick={onAction}
        >
          {step.cta.label}
          <ArrowRight aria-hidden strokeWidth={2} />
        </Button>
      )}
    </li>
  );
}
