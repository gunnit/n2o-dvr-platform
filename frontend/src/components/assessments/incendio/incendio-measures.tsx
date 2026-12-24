"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import type { FireLevel } from "./incendio-areas";
import {
  measureLines,
  selectionForLevel,
  staleMeasures,
} from "./incendio-measure-selection";
import type { FireMeasuresCatalogue } from "./use-fire-measures";

// ---------------------------------------------------------------------------
// Measures checklist. The recommended measures come from the
// `/api/v1/calculate/fire-measures` endpoint (backed by
// `app/data/fire_measures.py`), one list per level, loaded once for the screen
// by `useFireMeasures`. The displayed default remains local until the operator
// edits it; edits are mirrored into the owning form so persisted choices
// survive load/edit/save.
// ---------------------------------------------------------------------------

export interface IncendioMeasuresProps {
  /** Current risk level of this area: its list is the one offered. */
  livello: FireLevel;
  /** The recommended measures of every level, shared by all the areas. */
  catalogue: FireMeasuresCatalogue;
  /** Newline-delimited persisted selection for this area. */
  value: string | null;
  /** Writes the newline-delimited selection back to the owning form. */
  onChange: (value: string) => void;
}

const NO_MEASURES: readonly string[] = [];

export function IncendioMeasures({
  livello,
  catalogue,
  value,
  onChange,
}: IncendioMeasuresProps) {
  const [hasInteracted, setHasInteracted] = useState(false);
  const [custom, setCustom] = useState("");
  const { byLevel, error, loading } = catalogue;
  const measures = byLevel?.[livello] ?? NO_MEASURES;

  // A selection saved before a change of level was handled, or made while the
  // lists could not be loaded, can still name another level's measures. It is
  // the assessor's saved data: flagged here, never rewritten by opening it.
  const stale = useMemo(
    () => (byLevel ? staleMeasures(value, livello, byLevel) : NO_MEASURES),
    [byLevel, livello, value],
  );

  const persistedSelection = useMemo(() => measureLines(value), [value]);
  const selected = useMemo(
    () =>
      new Set(
        value === null && !hasInteracted ? measures : persistedSelection,
      ),
    [hasInteracted, measures, persistedSelection, value],
  );

  const customMeasures = useMemo(
    () => persistedSelection.filter((measure) => !measures.includes(measure)),
    [measures, persistedSelection],
  );

  const toggle = (m: string) => {
    const next = new Set(selected);
    if (next.has(m)) next.delete(m);
    else next.add(m);
    setHasInteracted(true);
    onChange(Array.from(next).join("\n"));
  };

  const addCustom = () => {
    const trimmed = custom.trim();
    if (!trimmed) return;
    const next = new Set(selected).add(trimmed);
    setHasInteracted(true);
    onChange(Array.from(next).join("\n"));
    setCustom("");
  };

  const allItems = [...measures, ...customMeasures];

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="type-h3">Misure consigliate — livello {livello}</h4>
        <div className="tnum text-13 text-muted-foreground">
          {selected.size} / {allItems.length} selezionate
        </div>
      </div>

      {loading && (
        <p className="mt-2 text-13 text-muted-foreground">
          Caricamento misure…
        </p>
      )}
      {error && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-13 text-destructive" role="alert">
            {error}
          </p>
          <Button type="button" variant="outline" onClick={catalogue.retry}>
            Riprova
          </Button>
        </div>
      )}

      {stale.length > 0 && byLevel && (
        <Callout
          tone="warn"
          role="alert"
          className="mt-3"
          title="Misure di un altro livello."
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const next = selectionForLevel(value, livello, byLevel);
                if (next !== null) onChange(next);
              }}
            >
              Usa le misure del livello {livello}
            </Button>
          }
        >
          {stale.length === 1
            ? `Una delle misure selezionate è consigliata per un altro livello di rischio, non per il livello ${livello}: nel documento comparirebbe sotto il livello ${livello}.`
            : `${stale.length} delle misure selezionate sono consigliate per un altro livello di rischio, non per il livello ${livello}: nel documento comparirebbero sotto il livello ${livello}.`}
        </Callout>
      )}

      <ul className="mt-2 space-y-0.5">
        {allItems.map((m) => {
          const isSelected = selected.has(m);
          return (
            <li key={m}>
              {/* The whole row is the control: a 16px box alone was too
                  small to hit on a tablet and had no name for a screen
                  reader (audit of 7 Sep 2026, F9). */}
              <button
                type="button"
                onClick={() => toggle(m)}
                aria-pressed={isSelected}
                className="-mx-1.5 flex min-h-9 w-[calc(100%+0.75rem)] items-start gap-2 rounded-sm px-1.5 py-2 text-left text-13 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-sm border transition-colors",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background",
                  )}
                >
                  {isSelected && (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3 w-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M3 8l3 3 7-7" />
                    </svg>
                  )}
                </span>
                <span
                  className={cn(
                    "leading-relaxed",
                    !isSelected && "text-muted-foreground line-through",
                  )}
                >
                  {m}
                </span>
                {stale.includes(m) && (
                  <span className="mt-0.5 shrink-0 text-13 text-muted-foreground">
                    altro livello
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Aggiungi misura personalizzata…"
          className="max-w-md flex-1"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={addCustom}
          disabled={!custom.trim()}
        >
          <Plus aria-hidden strokeWidth={2} />
          Aggiungi
        </Button>
      </div>
    </div>
  );
}
