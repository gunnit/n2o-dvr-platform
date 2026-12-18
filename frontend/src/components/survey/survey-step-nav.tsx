"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";

import { stepPosition, type SurveyStepRow } from "@/lib/survey-steps";
import { TONE_CHIP } from "@/lib/ui/tones";
import { cn } from "@/lib/utils";

const LIST_ID = "survey-step-list";

/**
 * The wizard's one progress element.
 *
 * From `xl` it is a list of the steps beside the form, kept in view while the
 * form scrolls. Below `xl` there is no room for a column, so it is one line
 * ("Passo 2 di 7" and the step's name) over a thin bar, and the same list
 * opens under it on request: the operator can still jump to a step from a
 * phone.
 *
 * It replaced three things that said the same: the row of numbered circles,
 * the side panel with a percentage ring and a second list, and "Passo N di 7"
 * in the bottom bar (layout audit of 18 Dec 2026).
 */
export function SurveyStepNav({
  rows,
  currentStep,
  onSelect,
}: {
  rows: readonly SurveyStepRow[];
  currentStep: number;
  onSelect: (index: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const position = stepPosition(currentStep);
  const currentLabel = rows[position.number - 1]?.label ?? "";

  return (
    <nav
      aria-label="Passi del sopralluogo"
      className="overflow-hidden rounded-md border border-border bg-white xl:sticky xl:top-20 xl:overflow-visible xl:rounded-none xl:border-0 xl:bg-transparent"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={LIST_ID}
        onClick={() => setExpanded((open) => !open)}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary xl:hidden"
      >
        <span className="min-w-0">
          <span className="tnum block text-13 text-muted-foreground">
            {position.label}
          </span>
          <span className="block truncate text-sm font-medium text-foreground">
            {currentLabel}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-13 font-medium text-primary">
          {expanded ? "Chiudi" : "Tutti i passi"}
          <ChevronDown
            aria-hidden
            className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")}
            strokeWidth={2}
          />
        </span>
      </button>
      <div
        role="progressbar"
        aria-label="Avanzamento del sopralluogo"
        aria-valuemin={1}
        aria-valuemax={position.total}
        aria-valuenow={position.number}
        aria-valuetext={`${position.label}: ${currentLabel}`}
        className="h-1 bg-muted xl:hidden"
      >
        <div
          className="h-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${position.percent}%` }}
        />
      </div>

      <p className="tnum mb-2 hidden px-3 text-13 text-muted-foreground xl:block">
        {position.label}
      </p>
      <ol
        id={LIST_ID}
        className={cn(
          "space-y-0.5 xl:block xl:p-0",
          expanded ? "block border-t border-border p-2 xl:border-t-0" : "hidden",
        )}
      >
        {rows.map((row) => (
          <li key={row.key}>
            <button
              type="button"
              disabled={row.disabled}
              title={row.hint ?? undefined}
              aria-current={row.state === "current" ? "step" : undefined}
              onClick={() => {
                onSelect(row.index);
                setExpanded(false);
              }}
              className={cn(
                "flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                row.state === "current"
                  ? "bg-primary/[0.06] font-medium text-primary"
                  : "text-label",
                row.disabled
                  ? "cursor-not-allowed text-muted-foreground"
                  : row.state !== "current" && "hover:bg-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  row.state === "current" && TONE_CHIP.brand,
                  row.state === "done" && TONE_CHIP.success,
                  row.state === "todo" &&
                    "border-border bg-white text-muted-foreground",
                )}
              >
                {row.state === "done" ? (
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                ) : (
                  row.number
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block">{row.label}</span>
                {row.optional && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Facoltativo
                  </span>
                )}
              </span>
              {row.state === "done" && (
                <span className="sr-only">, completato</span>
              )}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
