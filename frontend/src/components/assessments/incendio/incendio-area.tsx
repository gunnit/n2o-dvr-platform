"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useFormContext } from "react-hook-form";
import { CheckCircle2, ChevronRight, Copy, Trash2 } from "lucide-react";

import { SchedaAmbienteFields } from "@/components/ambienti/scheda-ambiente-fields";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TONE_CHIP } from "@/lib/ui/tones";
import { cn } from "@/lib/utils";
import type { Ambiente } from "@/types";

import { areaRowView, nextScore, type FireLevel } from "./incendio-areas";
import {
  FIRE_CHIP,
  computeArea,
  type AreaResult,
  type FireScore,
  type IncendioFormValues,
} from "./incendio-form";
import { selectionForLevel, staleMeasures } from "./incendio-measure-selection";
import { IncendioMeasures } from "./incendio-measures";
import { incendioAreaNameIsReadOnly } from "./incendio-roundtrip";
import { useFireMeasures } from "./use-fire-measures";

// ---------------------------------------------------------------------------
// Parameter copy — Italian labels from REFERENCE_DATA.md section 4.1.
// ---------------------------------------------------------------------------

interface ParamOption {
  value: FireScore;
  label: string;
  hint: string;
}

interface ParamDef {
  key: "inf" | "si" | "pi";
  code: string;
  title: string;
  description: string;
  options: [ParamOption, ParamOption, ParamOption];
}

const PARAMS: ParamDef[] = [
  {
    key: "inf",
    code: "INF",
    title: "Infiammabilità delle sostanze",
    description:
      "Caratteristiche di infiammabilità delle sostanze presenti nell'area.",
    options: [
      { value: 1, label: "A basso tasso", hint: "Sostanze a basso tasso di infiammabilità o assenti." },
      { value: 2, label: "Infiammabili", hint: "Presenza di sostanze infiammabili in quantità limitate." },
      { value: 3, label: "Altamente infiammabili", hint: "Sostanze altamente infiammabili, esplosive o fiamme libere." },
    ],
  },
  {
    key: "si",
    code: "SI",
    title: "Sorgenti di innesco",
    description: "Possibilità di sviluppo di un incendio per presenza di sorgenti di innesco.",
    options: [
      { value: 1, label: "Bassa", hint: "Sorgenti di innesco assenti o ben controllate." },
      { value: 2, label: "Limitata", hint: "Sorgenti presenti ma limitate a specifiche lavorazioni." },
      { value: 3, label: "Notevole", hint: "Sorgenti di innesco diffuse: fiamme libere, lavorazioni a caldo, impianti elettrici critici." },
    ],
  },
  {
    key: "pi",
    code: "PI",
    title: "Propagazione dell'incendio",
    description: "Probabilità che un incendio possa propagarsi all'interno dell'area.",
    options: [
      { value: 1, label: "Basso", hint: "Compartimentazione efficace, scarsa presenza di materiali combustibili." },
      { value: 2, label: "Medio", hint: "Presenza di materiali combustibili con compartimentazioni o misure di contenimento." },
      { value: 3, label: "Elevato", hint: "Notevole quantità di materiali combustibili, assenza di compartimentazione." },
    ],
  },
];

// ---------------------------------------------------------------------------
// The 1-2-3 choice. A real radio group: one tab stop, arrows move the choice,
// each option says whether it is checked (audit of 7 Sep 2026, F10). Below
// `sm` the three options stack, so a long label is never a row of its own
// beside two short ones (F14).
// ---------------------------------------------------------------------------

function ScoreGroup({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly ParamOption[];
  value: FireScore | undefined;
  onChange: (value: FireScore) => void;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, own: FireScore) => {
    const next = nextScore(value ?? own, event.key);
    if (next === null) return;
    event.preventDefault();
    onChange(next as FireScore);
    const group = event.currentTarget.parentElement;
    (group?.children[next - 1] as HTMLElement | undefined)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-1 gap-2 sm:grid-cols-3"
    >
      {options.map((opt, i) => {
        const checked = value === opt.value;
        // One tab stop for the group: the checked option, or the first one
        // while nothing is chosen.
        const tabbable = checked || (value === undefined && i === 0);
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={tabbable ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(event) => onKeyDown(event, opt.value)}
            className={cn(
              "flex min-h-10 items-center gap-2 rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              checked
                ? "border-primary bg-primary/[0.06] text-primary"
                : "border-border bg-white text-label hover:bg-muted",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "tnum inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                checked
                  ? "border-primary bg-primary text-white"
                  : "border-border text-muted-foreground",
              )}
            >
              {opt.value}
            </span>
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A section of the open area: no box, a hairline between one and the next.
// From `lg` the title sits beside its controls, as in a settings form.
// ---------------------------------------------------------------------------

function AreaSection({
  title,
  code,
  description,
  children,
}: {
  title: string;
  /** INF, SI, PI: the abbreviation the allegato prints. */
  code?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-8 gap-y-3 px-4 py-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)]">
      <div className="min-w-0">
        <h4 className="type-h3 flex flex-wrap items-baseline gap-x-2">
          {code && (
            <span className="tnum text-13 font-semibold text-muted-foreground">
              {code}
            </span>
          )}
          {title}
        </h4>
        {description && (
          <p className="mt-1 text-13 text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

const FIELD_LABEL = "mb-1.5 block text-13 font-medium text-label";
const CHIP =
  "inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium";

// ---------------------------------------------------------------------------
// One area: a row that says name, level and whether anything is missing, and
// the form under it. The form stays mounted while folded, so its values, its
// errors and the measures the operator ticked are kept.
// ---------------------------------------------------------------------------

export interface IncendioAreaProps {
  index: number;
  totalAreas: number;
  result: AreaResult | undefined;
  ambienti?: Ambiente[];
  open: boolean;
  onToggle: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

export function IncendioArea({
  index,
  totalAreas,
  result,
  ambienti = [],
  open,
  onToggle,
  onDuplicate,
  onRemove,
}: IncendioAreaProps) {
  const {
    register,
    setValue,
    watch,
    formState: { errors, dirtyFields },
  } = useFormContext<IncendioFormValues>();
  const catalogue = useFireMeasures();
  // The last change of level that replaced this area's selection of measures.
  const [levelChange, setLevelChange] = useState<{
    from: FireLevel;
    to: FireLevel;
  } | null>(null);

  const current = watch(`areas.${index}`);
  const areaErrors = errors.areas?.[index];
  const linkedNameIsReadOnly = incendioAreaNameIsReadOnly(
    current?.ambiente_id ?? null,
    ambienti.map((ambiente) => ambiente.id),
  );
  const linked = current?.ambiente_id
    ? ambienti.find((amb) => amb.id === current.ambiente_id)
    : undefined;

  // Counted here so that the row says it while the area is closed: a
  // selection saved before the measures followed the level is found without
  // opening every area.
  const staleCount =
    result?.livello && catalogue.byLevel
      ? staleMeasures(
          current?.misure_prevenzione ?? null,
          result.livello,
          catalogue.byLevel,
        ).length
      : 0;
  const row = areaRowView({
    index,
    nome: current?.nome ?? "",
    livello: result?.livello ?? null,
    totale: result?.totale ?? null,
    valid: result?.valid ?? false,
    staleMeasures: staleCount,
  });
  // Said until the assessor edits the checklist or saves: after that the
  // selection is theirs again.
  const levelNotice =
    levelChange &&
    levelChange.to === result?.livello &&
    dirtyFields.areas?.[index]?.misure_prevenzione
      ? levelChange
      : null;
  const headerId = `incendio-area-${index}-header`;
  const panelId = `incendio-area-${index}-panel`;
  const set = (key: "inf" | "si" | "pi", value: FireScore) => {
    setValue(`areas.${index}.${key}`, value, {
      shouldValidate: true,
      shouldDirty: true,
    });

    // The measures are one list per level and the lists share nothing. A
    // selection the assessor made at the old level names none of the new
    // level's measures, so it is replaced here, in the same step as the score,
    // by the new level's measures plus the assessor's own. An untouched
    // checklist (`null`) already follows the level by itself.
    const from = result?.livello ?? null;
    const to = computeArea({
      nome: current?.nome ?? "",
      inf: current?.inf,
      si: current?.si,
      pi: current?.pi,
      [key]: value,
    }).livello;
    if (!from || !to || from === to) return;
    const selection = current?.misure_prevenzione ?? null;
    if (selection === null || !catalogue.byLevel) {
      // Nothing was replaced. Without the lists the selection stays as it is
      // and the checklist flags it once they arrive.
      setLevelChange(null);
      return;
    }
    setValue(
      `areas.${index}.misure_prevenzione`,
      selectionForLevel(selection, to, catalogue.byLevel),
      { shouldValidate: true, shouldDirty: true },
    );
    setLevelChange({ from, to });
  };

  return (
    <li className="border-b border-border last:border-b-0">
      {/* The open area keeps its row in view from `lg`, just under the app
          header (h-14): its level chip is the live result of the scores
          below, and the body is longer than a screen. */}
      <h3
        className={cn(
          "bg-white",
          open && "border-b border-border lg:sticky lg:top-14 lg:z-10",
        )}
      >
        <button
          type="button"
          id={headerId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
            strokeWidth={2}
          />
          <span className="min-w-0 flex-1 text-sm">
            <span className="tnum text-muted-foreground">{row.ordinal}</span>
            <span className="text-muted-foreground"> · </span>
            {row.name ? (
              <span className="font-medium text-foreground">{row.name}</span>
            ) : (
              <span className="text-muted-foreground">senza nome</span>
            )}
          </span>
          {row.issue && (
            <span className={cn(CHIP, TONE_CHIP.warning)}>{row.issue}</span>
          )}
          {row.note && (
            <span className={cn(CHIP, TONE_CHIP.warning)}>{row.note}</span>
          )}
          {row.level && result?.livello && (
            <span className={cn(CHIP, "tnum", FIRE_CHIP[result.livello])}>
              {row.level}
            </span>
          )}
          {!row.issue && !row.note && (
            <CheckCircle2
              role="img"
              aria-label="Compilata"
              className="h-4 w-4 shrink-0 text-success"
              strokeWidth={2}
            />
          )}
        </button>
      </h3>

      <div
        id={panelId}
        role="region"
        aria-labelledby={headerId}
        hidden={!open}
        className="divide-y divide-border"
      >
        <AreaSection
          title="Area"
          description={
            ambienti.length > 0
              ? "Scegli uno degli ambienti del sopralluogo, oppure «Altro» per un'area con un nome suo."
              : undefined
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ambienti.length > 0 && (
              <div>
                <label
                  htmlFor={`areas.${index}.ambiente_select`}
                  className={FIELD_LABEL}
                >
                  Locale / Ambiente
                </label>
                <Select
                  id={`areas.${index}.ambiente_select`}
                  className="w-full"
                  value={current?.ambiente_id ?? "__altro__"}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__altro__") {
                      setValue(`areas.${index}.ambiente_id`, null, {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                      return;
                    }
                    const ambiente = ambienti.find((amb) => amb.id === val);
                    if (ambiente) {
                      setValue(`areas.${index}.ambiente_id`, ambiente.id, {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                      setValue(`areas.${index}.nome`, ambiente.nome, {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                    }
                  }}
                >
                  {ambienti.map((amb) => (
                    <option key={amb.id} value={amb.id}>
                      {amb.nome}
                      {amb.tipo ? ` (${amb.tipo})` : ""}
                    </option>
                  ))}
                  <option value="__altro__">Altro (inserisci manualmente)</option>
                </Select>
              </div>
            )}
            <div>
              <label htmlFor={`areas.${index}.nome`} className={FIELD_LABEL}>
                Nome / identificativo area
              </label>
              <Input
                id={`areas.${index}.nome`}
                placeholder="Es. Magazzino materie prime"
                maxLength={255}
                readOnly={linkedNameIsReadOnly}
                // A read-only field that looks editable reads as broken
                // (audit of 7 Sep 2026, F8): grey it and say why below.
                className={cn(
                  linkedNameIsReadOnly &&
                    "cursor-default bg-muted text-label focus-visible:ring-0",
                )}
                aria-invalid={areaErrors?.nome ? true : undefined}
                aria-describedby={
                  linkedNameIsReadOnly ? `areas.${index}.nome-hint` : undefined
                }
                {...register(`areas.${index}.nome`, {
                  onChange: () => {
                    // If the linked Ambiente is no longer available, a
                    // manual rename turns this into an unlinked area rather
                    // than persisting contradictory identifiers and names.
                    if (current?.ambiente_id) {
                      setValue(`areas.${index}.ambiente_id`, null, {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                    }
                  },
                })}
              />
              {linkedNameIsReadOnly && (
                <p
                  id={`areas.${index}.nome-hint`}
                  className="mt-1 text-13 text-muted-foreground"
                >
                  Il nome è quello dell&apos;ambiente. Per scriverne uno,
                  scegli «Altro».
                </p>
              )}
              {areaErrors?.nome && (
                <p className="mt-1 text-13 text-destructive">
                  {areaErrors.nome.message}
                </p>
              )}
            </div>
          </div>
        </AreaSection>

        {PARAMS.map((p) => {
          const val = current?.[p.key] as FireScore | undefined;
          const selectedOption = p.options.find((o) => o.value === val);
          const err = areaErrors?.[p.key];
          return (
            <AreaSection
              key={p.key}
              code={p.code}
              title={p.title}
              description={p.description}
            >
              <ScoreGroup
                label={p.title}
                options={p.options}
                value={val}
                onChange={(value) => set(p.key, value)}
              />
              {selectedOption && (
                <p className="text-13 text-muted-foreground">
                  {selectedOption.hint}
                </p>
              )}
              {err && (
                <p className="text-13 text-destructive" role="alert">
                  {err.message as string}
                </p>
              )}
            </AreaSection>
          );
        })}

        {/* Right under the scores: the checklist it speaks of is two screens
            further down, and the assessor is looking here. */}
        {levelNotice && (
          <div className="px-4 py-4">
            <Callout tone="info" role="status">
              Il livello è passato da {levelNotice.from} a {levelNotice.to}.
              Le misure consigliate, più sotto, sono ora quelle del livello{" "}
              {levelNotice.to}, tutte selezionate; le misure aggiunte a mano
              sono rimaste. Controlla la selezione prima di salvare.
            </Callout>
          </div>
        )}

        <AreaSection
          title="Dotazioni antincendio presenti"
          description="Indica le quantità presenti nell'area valutata."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ["estintori_presenti", "Estintori"],
                ["idranti_presenti", "Idranti"],
                ["uscite_emergenza", "Uscite di emergenza"],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label
                  htmlFor={`areas.${index}.${field}`}
                  className={FIELD_LABEL}
                >
                  {label}
                </label>
                <Input
                  id={`areas.${index}.${field}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  aria-invalid={areaErrors?.[field] ? true : undefined}
                  {...register(`areas.${index}.${field}`, {
                    valueAsNumber: true,
                  })}
                />
                {areaErrors?.[field] && (
                  <p className="mt-1 text-13 text-destructive">
                    {areaErrors[field]?.message}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div>
            <label htmlFor={`areas.${index}.note`} className={FIELD_LABEL}>
              Note
            </label>
            <Textarea
              id={`areas.${index}.note`}
              placeholder="Annotazioni specifiche sull'area, verifiche o criticità…"
              {...register(`areas.${index}.note`)}
            />
          </div>
        </AreaSection>

        {/* Segnalazione 2026-08-25: the scheda ambiente (descrizione,
            materiali, persone max, sorgenti di innesco) lives on the
            linked Ambiente so the PEE reads the same facts. Only offered
            when the area is linked — a manual "Altro" area has no row to
            hold them. */}
        {linked && (
          <div className="px-4 py-5">
            <SchedaAmbienteFields ambiente={linked} plain />
          </div>
        )}

        {result?.complete && result.livello && (
          <div className="px-4 py-5">
            <IncendioMeasures
              livello={result.livello}
              catalogue={catalogue}
              value={current?.misure_prevenzione ?? null}
              onChange={(value) => {
                setLevelChange(null);
                setValue(`areas.${index}.misure_prevenzione`, value, {
                  shouldValidate: true,
                  shouldDirty: true,
                });
              }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3">
          <Button
            type="button"
            variant="outline"
            onClick={onDuplicate}
            title="Crea una nuova area con gli stessi punteggi INF, SI e PI"
          >
            <Copy aria-hidden strokeWidth={2} />
            Duplica area
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onRemove}
            disabled={totalAreas <= 1}
            title={
              totalAreas <= 1
                ? "Deve esserci almeno un'area"
                : "Rimuovi questa area"
            }
          >
            <Trash2 aria-hidden strokeWidth={2} />
            Rimuovi
          </Button>
        </div>
      </div>
    </li>
  );
}
