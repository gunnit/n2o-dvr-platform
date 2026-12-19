"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  FormProvider,
  useFieldArray,
  useForm,
  type UseFormReturn,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TONE_CHIP } from "@/lib/ui/tones";

import type { Ambiente } from "@/types";
import { IncendioArea } from "./incendio-area";
import {
  areaRowView,
  areeLabel,
  initialOpenArea,
  newArea,
  openAfterRemove,
  toggleArea,
} from "./incendio-areas";

// ---------------------------------------------------------------------------
// Domain model — mirrors backend/app/services/risk_calculator.py::calculate_fire_risk.
// Score bands: 3-4 = Basso, 5-7 = Medio, 8-9 = Alto.
// ---------------------------------------------------------------------------

export type FireLivello = "Basso" | "Medio" | "Alto";
export type FireScore = 1 | 2 | 3;

export interface AreaResult {
  nome: string;
  inf?: FireScore;
  si?: FireScore;
  pi?: FireScore;
  totale: number | null;
  livello: FireLivello | null;
  complete: boolean;
  /** Whether every field of the area passes the form schema. */
  valid: boolean;
}

export interface IncendioResult {
  areas: AreaResult[];
  maxLivello: FireLivello | null;
  allComplete: boolean;
}

export function livelloFor(totale: number): FireLivello {
  if (totale <= 4) return "Basso";
  if (totale <= 7) return "Medio";
  return "Alto";
}

export function computeArea(values: {
  nome: string;
  inf?: number;
  si?: number;
  pi?: number;
}): Omit<AreaResult, "valid"> {
  const { nome, inf, si, pi } = values;
  if (inf === undefined || si === undefined || pi === undefined) {
    return {
      nome,
      inf: inf as FireScore | undefined,
      si: si as FireScore | undefined,
      pi: pi as FireScore | undefined,
      totale: null,
      livello: null,
      complete: false,
    };
  }
  const totale = inf + si + pi;
  return {
    nome,
    inf: inf as FireScore,
    si: si as FireScore,
    pi: pi as FireScore,
    totale,
    livello: livelloFor(totale),
    complete: true,
  };
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const RANGE_MSG = "Valore consentito: 1-3";

export const areaSchema = z.object({
  ambiente_id: z.string().nullable(),
  nome: z
    .string()
    .min(1, "Nome area richiesto")
    .max(255, "Nome area: massimo 255 caratteri"),
  inf: z
    .number({ message: RANGE_MSG })
    .int(RANGE_MSG)
    .min(1, RANGE_MSG)
    .max(3, RANGE_MSG),
  si: z
    .number({ message: RANGE_MSG })
    .int(RANGE_MSG)
    .min(1, RANGE_MSG)
    .max(3, RANGE_MSG),
  pi: z
    .number({ message: RANGE_MSG })
    .int(RANGE_MSG)
    .min(1, RANGE_MSG)
    .max(3, RANGE_MSG),
  note: z.string(),
  misure_prevenzione: z.string().nullable(),
  estintori_presenti: z
    .number({ message: "Inserisci un numero intero non negativo" })
    .int("Inserisci un numero intero non negativo")
    .min(0, "Inserisci un numero intero non negativo"),
  idranti_presenti: z
    .number({ message: "Inserisci un numero intero non negativo" })
    .int("Inserisci un numero intero non negativo")
    .min(0, "Inserisci un numero intero non negativo"),
  uscite_emergenza: z
    .number({ message: "Inserisci un numero intero non negativo" })
    .int("Inserisci un numero intero non negativo")
    .min(0, "Inserisci un numero intero non negativo"),
});

export const incendioFormSchema = z.object({
  areas: z.array(areaSchema).min(1, "Almeno un'area è richiesta"),
});

export type IncendioFormValues = z.infer<typeof incendioFormSchema>;

type AreaValues = IncendioFormValues["areas"][number];

/**
 * A new area for the form. `IncendioFormValues` is the shape of an area that
 * passes the schema, and a new one does not yet: its three scores are unset
 * until the assessor picks them (`newArea`). `computeArea`, the score control
 * and the save guard all read the scores as possibly missing.
 */
function blankArea(): AreaValues {
  return newArea() as unknown as AreaValues;
}

// ---------------------------------------------------------------------------
// Level chips: the app's success / warning / danger tones, nothing local.
// ---------------------------------------------------------------------------

export const FIRE_CHIP: Record<FireLivello, string> = {
  Basso: TONE_CHIP.success,
  Medio: TONE_CHIP.warning,
  Alto: TONE_CHIP.danger,
};

// ---------------------------------------------------------------------------
// Hook helper — exposes the typed form so the page can build buttons + submit.
// ---------------------------------------------------------------------------

export interface UseIncendioFormOptions {
  initial?: IncendioFormValues;
}

export function useIncendioForm(
  options: UseIncendioFormOptions = {},
): UseFormReturn<IncendioFormValues> {
  const { initial } = options;
  return useForm<IncendioFormValues>({
    resolver: zodResolver(incendioFormSchema),
    defaultValues: initial ?? { areas: [blankArea()] },
    mode: "onChange",
  });
}

// ---------------------------------------------------------------------------
// Compute helpers for external consumers (page owns max livello badge, VVF
// banner, etc.).
// ---------------------------------------------------------------------------

export function computeIncendioResult(values: IncendioFormValues): IncendioResult {
  const areas = values.areas.map((a) => ({
    ...computeArea(a),
    valid: areaSchema.safeParse(a).success,
  }));
  const levels = areas
    .map((a) => a.livello)
    .filter((l): l is FireLivello => l !== null);
  let maxLivello: FireLivello | null = null;
  if (levels.includes("Alto")) maxLivello = "Alto";
  else if (levels.includes("Medio")) maxLivello = "Medio";
  else if (levels.includes("Basso")) maxLivello = "Basso";
  return {
    areas,
    maxLivello,
    allComplete: areas.length > 0 && areas.every((a) => a.complete),
  };
}

// ---------------------------------------------------------------------------
// Main form: the areas as folding rows, one open at a time.
// ---------------------------------------------------------------------------

export interface IncendioFormProps {
  form: UseFormReturn<IncendioFormValues>;
  onResultChange?: (result: IncendioResult) => void;
  ambienti?: Ambiente[];
}

/** Where the keyboard focus goes after the list of areas has changed. */
type FocusTarget = { kind: "field" | "header"; index: number } | null;

export function IncendioForm({ form, onResultChange, ambienti = [] }: IncendioFormProps) {
  const { control, watch } = form;
  const { fields, append, remove } = useFieldArray({
    control,
    name: "areas",
  });
  // The page mounts this form once the saved areas are in it, so the count
  // at mount is the real one: a single area opens, a saved set of several
  // opens as a list of rows.
  const [openIndex, setOpenIndex] = useState<number | null>(() =>
    initialOpenArea(fields.length),
  );
  const [removeIndex, setRemoveIndex] = useState<number | null>(null);
  const pendingFocus = useRef<FocusTarget>(null);

  const watched = watch();
  const result = useMemo(() => computeIncendioResult(watched), [watched]);

  // H-02 (US-3.12): `computeIncendioResult` always returns a fresh object,
  // and the parent's setState tends to land in a state object that — even
  // when shallow-equal — looks different to React by reference. That tripped
  // an infinite render loop (48+ "Maximum update depth exceeded" logs on
  // every interaction). Key the effect off a stable content-hash instead of
  // the object reference so the parent is only notified when the result
  // actually changes.
  const lastHashRef = useRef<string>("");
  const resultHash = useMemo(() => {
    const parts = [
      result.maxLivello ?? "",
      result.allComplete ? "1" : "0",
      ...result.areas.map(
        (a) =>
          `${a.nome}|${a.inf ?? ""}|${a.si ?? ""}|${a.pi ?? ""}|${a.totale ?? ""}|${a.livello ?? ""}|${a.valid ? "1" : "0"}`,
      ),
    ];
    return parts.join("§");
  }, [result]);

  useEffect(() => {
    if (lastHashRef.current === resultHash) return;
    lastHashRef.current = resultHash;
    onResultChange?.(result);
    // `result` is intentionally excluded — the hash captures its content,
    // and including `result` would re-fire the effect on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultHash, onResultChange]);

  // A new area opens with the keyboard in its first field; after a removal
  // the focus lands on a row that still exists, not on the page body. The
  // target is taken only once its element is on screen: the row may reach the
  // DOM one render after the click that asked for it.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const el =
      target.kind === "header"
        ? document.getElementById(`incendio-area-${target.index}-header`)
        : document
            .getElementById(`incendio-area-${target.index}-panel`)
            ?.querySelector<HTMLElement>("select, input");
    if (!el || el.offsetParent === null) return;
    pendingFocus.current = null;
    el.focus();
  });

  const openNew = () => {
    // `fields.length` is the index the appended area is about to take.
    setOpenIndex(fields.length);
    pendingFocus.current = { kind: "field", index: fields.length };
  };

  const handleAdd = () => {
    append(blankArea(), { shouldFocus: false });
    openNew();
  };

  // The copy takes the three scores and nothing else: name, quantities and
  // notes belong to the room they were written for. Scores not yet chosen
  // stay unset in the copy.
  const handleDuplicate = (index: number) => {
    const current = watched.areas[index];
    if (!current) return;
    append(
      {
        ...blankArea(),
        inf: current.inf,
        si: current.si,
        pi: current.pi,
      },
      { shouldFocus: false },
    );
    openNew();
  };

  const confirmRemove = () => {
    if (removeIndex === null || fields.length <= 1) return;
    remove(removeIndex);
    setOpenIndex((open) => openAfterRemove(open, removeIndex));
    pendingFocus.current = {
      kind: "header",
      index: Math.min(removeIndex, fields.length - 2),
    };
    setRemoveIndex(null);
  };

  const removing =
    removeIndex === null ? null : result.areas[removeIndex] ?? null;
  const removingRow =
    removing && removeIndex !== null
      ? areaRowView({ index: removeIndex, ...removing })
      : null;

  return (
    <FormProvider {...form}>
      <section
        aria-labelledby="incendio-aree"
        className="rounded-md border border-border bg-white"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
          <h2 id="incendio-aree" className="type-h2">
            Aree valutate
          </h2>
          <p className="text-13 text-muted-foreground">
            <span className="tnum">{areeLabel(fields.length)}</span> · se ne
            apre una alla volta
          </p>
        </div>

        <ol className="border-t border-border">
          {fields.map((field, index) => (
            <IncendioArea
              key={field.id}
              index={index}
              totalAreas={fields.length}
              result={result.areas[index]}
              ambienti={ambienti}
              open={openIndex === index}
              onToggle={() => setOpenIndex((open) => toggleArea(open, index))}
              onDuplicate={() => handleDuplicate(index)}
              onRemove={() => setRemoveIndex(index)}
            />
          ))}
        </ol>

        <div className="px-4 py-3">
          <Button type="button" variant="outline" onClick={handleAdd}>
            <Plus aria-hidden strokeWidth={2} />
            Aggiungi area
          </Button>
        </div>
      </section>

      <Dialog
        open={removeIndex !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setRemoveIndex(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rimuovere l&apos;area?</DialogTitle>
            <DialogDescription>
              {removingRow
                ? `${removingRow.ordinal}${removingRow.name ? ` «${removingRow.name}»` : ""} sarà tolta dalla valutazione, con punteggi, dotazioni e note. `
                : ""}
              Nel fascicolo la rimozione vale dal prossimo salvataggio.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRemoveIndex(null)}
            >
              Annulla
            </Button>
            <Button type="button" variant="destructive" onClick={confirmRemove}>
              Rimuovi area
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FormProvider>
  );
}
