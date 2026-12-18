"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";

import {
  formatVisitDate,
  todoWindow,
  type TodoItem,
} from "@/lib/dashboard-todos";
import { TONE_CHIP, type Tone } from "@/lib/ui/tones";
import { cn } from "@/lib/utils";

/**
 * "Da fare": the first thing on the dashboard.
 *
 * One compact list for everything waiting on the operator: health-surveillance
 * visits overdue or coming due, and surveys still open. It replaces the two
 * side-by-side visit cards and the "Da fare oggi" panel that sat in the side
 * column. The order and the wording come from `lib/dashboard-todos.ts`.
 */

const CHIP: Record<TodoItem["tone"], Tone> = {
  danger: "danger",
  warning: "warning",
  info: "info",
  neutral: "neutral",
};

const WHEN_CLASS: Record<TodoItem["tone"], string> = {
  danger: "text-destructive",
  warning: "text-warning",
  info: "text-muted-foreground",
  neutral: "text-muted-foreground",
};

export function TodoList({
  items,
  visits,
  windowDays,
}: {
  items: readonly TodoItem[];
  /** Where the visits request stands: the surveys are known before it. */
  visits: "loading" | "error" | "ready";
  /** How far ahead "in scadenza" looks, in days. */
  windowDays: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const { shown, foldable, moreDrafts } = todoWindow(items, showAll);

  return (
    <section
      aria-labelledby="da-fare"
      className="overflow-hidden rounded-md border border-border bg-white"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3">
        <h2 id="da-fare" className="type-h2 flex items-center gap-2">
          Da fare
          {items.length > 0 && (
            <span className="tnum rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-label">
              {items.length}
            </span>
          )}
        </h2>
        <p className="text-13 text-muted-foreground">
          Visite VDT scadute o in scadenza entro {windowDays} giorni,
          sopralluoghi aperti
        </p>
      </div>

      {items.length === 0 && visits === "ready" ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-label">
          <CheckCircle2
            aria-hidden
            className="h-4 w-4 shrink-0 text-success"
            strokeWidth={2}
          />
          Niente in sospeso: nessuna visita in scadenza e nessun sopralluogo
          aperto.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((item) => {
            const context = [
              item.subject !== item.aziendaName ? item.aziendaName : "",
              item.detail,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium",
                      TONE_CHIP[CHIP[item.tone]],
                    )}
                  >
                    {item.label}
                  </span>
                  {/* On a phone the chip and the date share the first line and
                      the name takes the next one whole; beside a long chip it
                      was squeezed into a three-line column. */}
                  <span className="order-3 basis-full text-sm sm:order-none sm:min-w-[12rem] sm:flex-1 sm:basis-auto">
                    <span className="font-medium text-foreground">
                      {item.subject}
                    </span>
                    {context && (
                      <span className="text-muted-foreground">
                        {" · "}
                        {context}
                      </span>
                    )}
                  </span>
                  {item.when && (
                    <span className="tnum order-2 ml-auto shrink-0 text-13 sm:order-none sm:ml-0">
                      <span className="text-muted-foreground">
                        {formatVisitDate(item.date)}
                      </span>{" "}
                      <span className={cn("font-medium", WHEN_CLASS[item.tone])}>
                        {item.when}
                      </span>
                    </span>
                  )}
                  <ChevronRight
                    aria-hidden
                    className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block"
                    strokeWidth={2}
                  />
                </Link>
              </li>
            );
          })}
          {moreDrafts > 0 && (
            <li>
              <Link
                href="/survey"
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-13 text-label transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <span>
                  {moreDrafts === 1
                    ? "Un altro sopralluogo da completare"
                    : `Altri ${moreDrafts} sopralluoghi da completare`}
                  : sono nell&apos;elenco Sopralluoghi
                </span>
                <ChevronRight
                  aria-hidden
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  strokeWidth={2}
                />
              </Link>
            </li>
          )}
          {visits === "loading" && (
            <li className="px-4 py-2.5 text-13 text-muted-foreground">
              Caricamento delle visite…
            </li>
          )}
          {visits === "error" && (
            <li className="px-4 py-2.5 text-13 text-warning">
              Le scadenze della sorveglianza sanitaria non sono disponibili in
              questo momento.
            </li>
          )}
        </ul>
      )}

      {foldable && (
        <div className="border-t border-border px-2 py-1.5">
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll((v) => !v)}
            className="inline-flex min-h-8 items-center rounded-sm px-2 text-13 font-medium text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {showAll ? "Mostra meno" : `Mostra tutti (${items.length})`}
          </button>
        </div>
      )}
    </section>
  );
}
