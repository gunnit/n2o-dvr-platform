"use client";

/**
 * Standalone Rischi editor — extracted from the (now-removed) Step 6 of the
 * survey wizard so admins / N2O staff can run the risk-evaluation pass on a
 * full-width page without the wizard chrome (feedback 2026-04-30 #2 + #5).
 *
 * The editor is data-decoupled: it loads its own valutazioni from the
 * backend via `apiFetch` and posts them through the same /rischi/batch
 * endpoint the wizard used. Just pass `aziendaId` + `ambienti[]` and
 * (optionally) `attrezzature[]` for the equipment-driven category surfacing.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { useApi } from "@/hooks/use-api";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  Camera,
  Check,
  CloudOff,
  Loader2,
  Sparkles,
  Wrench,
} from "lucide-react";
import { HelpTooltip } from "@/components/ui/help-tooltip";
import { Callout } from "@/components/ui/callout";
import { NoticeDialog, useOnceNotice } from "@/components/ui/notice-dialog";

// Shape of POST .../rischi/suggerisci — held for review before it is
// applied (see aiProposalByAmbiente).
interface AiRischiProposalItem {
  categoria_rischio: string;
  applicabile: boolean;
  pericolo: string;
  probabilita_p: number;
  danno_d: number;
  motivazione: string;
}

interface AiRischiProposal {
  items: AiRischiProposalItem[];
  sintesi: string;
}
import {
  RISK_BAR,
  RISK_CHIP,
  RISK_LABEL,
  RISK_ORDER,
  RISK_RANGE,
  livelloFor,
} from "@/lib/ui/risk";
import { TONE_CHIP, TONE_SURFACE } from "@/lib/ui/tones";
import { nextChoice } from "@/lib/ui/choice-keys";
import { cn } from "@/lib/utils";
import {
  canonicalTipoLabel,
  normalizeAmbienteTipo,
} from "@/lib/ambiente-tipo";
import type {
  Ambiente,
  Attrezzatura,
  LivelloRischio,
  ValutazioneRischio,
} from "@/types";
import {
  PericoliPanel,
  type PericoliSummary,
} from "@/components/survey/pericoli-panel";
import { PD_VALUES, indiceBarPercent, riskRowLabels } from "./risk-row";

// Six columns from `xl`, shared by the header row and every category row so
// they line up without a <table>. Below `xl` a row is a two-line block.
const RISK_COLS =
  "xl:grid-cols-[minmax(11rem,1.6fr)_8.5rem_10.5rem_10.5rem_7rem_minmax(8.5rem,1fr)]";

// Map short category name (DB) → canonical long form used by the catalog
// API (PericoloLibreria.categoria). Mirrors backend
// reference_data.CATEGORIA_SHORT_TO_LONG.
const CATEGORIA_LONG: Record<string, string> = {
  Strutture: "Strutture",
  Macchine: "Macchine",
  Elettrici: "Impianti Elettrici",
  Incendio: "Incendio-Esplosioni",
  Chimici: "Agenti Chimici",
  Fisici: "Agenti Fisici",
  Biologici: "Agenti Biologici",
  Cancerogeni: "Agenti Cancerogeni",
  Organizzazione: "Organizzazione del Lavoro",
  Psicologici: "Fattori Psicologici",
  Ergonomici: "Fattori Ergonomici",
};

const CATEGORIE_RISCHIO = [
  "Strutture",
  "Macchine",
  "Elettrici",
  "Incendio",
  "Chimici",
  "Fisici",
  "Biologici",
  "Cancerogeni",
  "Organizzazione",
  "Psicologici",
  "Ergonomici",
] as const;

type CategoriaRischio = (typeof CATEGORIE_RISCHIO)[number];

// ---------------------------------------------------------------------------
// Contextual filtering per ambiente.tipo
// ---------------------------------------------------------------------------
const RISCHI_PER_AMBIENTE: Record<string, CategoriaRischio[]> = {
  ufficio: [
    "Strutture",
    "Elettrici",
    "Incendio",
    "Fisici",
    "Organizzazione",
    "Psicologici",
    "Ergonomici",
  ],
  magazzino: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Fisici",
    "Ergonomici",
    "Organizzazione",
  ],
  cucina: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Chimici",
    "Fisici",
    "Biologici",
    "Ergonomici",
    "Organizzazione",
  ],
  produzione: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Chimici",
    "Fisici",
    "Biologici",
    "Cancerogeni",
    "Organizzazione",
    "Ergonomici",
  ],
  laboratorio: [...CATEGORIE_RISCHIO],
  esterno: [
    "Strutture",
    "Fisici",
    "Organizzazione",
    "Ergonomici",
    "Incendio",
  ],
  negozio: [
    "Strutture",
    "Elettrici",
    "Incendio",
    "Ergonomici",
    "Organizzazione",
  ],
  altro: [...CATEGORIE_RISCHIO],
};

function getCategorieForTipo(
  tipo: string | undefined | null,
): CategoriaRischio[] {
  const bucket = normalizeAmbienteTipo(tipo);
  return RISCHI_PER_AMBIENTE[bucket] ?? [...CATEGORIE_RISCHIO];
}

// Categories that are pre-flagged "applicabile" for a given environment.
const DEFAULT_APPLICABLE_PER_AMBIENTE: Record<string, CategoriaRischio[]> = {
  ufficio: [
    "Strutture",
    "Elettrici",
    "Incendio",
    "Fisici",
    "Organizzazione",
    "Psicologici",
    "Ergonomici",
  ],
  magazzino: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Fisici",
    "Ergonomici",
    "Organizzazione",
  ],
  cucina: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Chimici",
    "Fisici",
    "Biologici",
    "Ergonomici",
    "Organizzazione",
  ],
  produzione: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Chimici",
    "Fisici",
    "Organizzazione",
    "Ergonomici",
  ],
  laboratorio: [
    "Strutture",
    "Macchine",
    "Elettrici",
    "Incendio",
    "Chimici",
    "Fisici",
    "Biologici",
    "Cancerogeni",
    "Organizzazione",
    "Ergonomici",
  ],
  esterno: [
    "Strutture",
    "Fisici",
    "Organizzazione",
    "Ergonomici",
    "Incendio",
  ],
  negozio: [
    "Strutture",
    "Elettrici",
    "Incendio",
    "Ergonomici",
    "Organizzazione",
  ],
};

const DEFAULT_APPLICABLE_FALLBACK: ReadonlyArray<CategoriaRischio> = [
  "Strutture",
  "Elettrici",
  "Incendio",
  "Fisici",
  "Organizzazione",
  "Ergonomici",
];

function getDefaultApplicable(
  tipo: string | undefined | null,
): Set<CategoriaRischio> {
  const bucket = normalizeAmbienteTipo(tipo);
  return new Set(
    DEFAULT_APPLICABLE_PER_AMBIENTE[bucket] ?? DEFAULT_APPLICABLE_FALLBACK,
  );
}

// ---------------------------------------------------------------------------
// Attrezzature-driven risk override
// ---------------------------------------------------------------------------
const EQUIPMENT_RISK_KEYWORDS: ReadonlyArray<{
  keywords: readonly string[];
  categorie: readonly CategoriaRischio[];
}> = [
  {
    keywords: ["saldatrice", "saldatura"],
    categorie: ["Macchine", "Chimici", "Cancerogeni", "Fisici", "Incendio"],
  },
  {
    keywords: [
      "tornio",
      "fresa",
      "pressa",
      "trapano a colonna",
      "trapano colonna",
      "carroponte",
      "rettificatrice",
    ],
    categorie: ["Macchine", "Fisici"],
  },
  { keywords: ["nastro trasportatore"], categorie: ["Macchine"] },
  {
    keywords: ["muletto", "carrello elevatore", "transpallet elettrico"],
    categorie: ["Macchine", "Fisici"],
  },
  {
    keywords: ["forno", "piano cottura", "fornello", "friggitrice"],
    categorie: ["Incendio", "Fisici"],
  },
  {
    keywords: ["affettatrice", "tritacarne", "impastatrice"],
    categorie: ["Macchine"],
  },
  {
    keywords: ["cappa aspirante", "cappa estrazione"],
    categorie: ["Chimici"],
  },
  { keywords: ["cappa chimica"], categorie: ["Chimici", "Cancerogeni"] },
  { keywords: ["centrifuga"], categorie: ["Macchine", "Fisici"] },
  { keywords: ["autoclave"], categorie: ["Biologici", "Fisici"] },
  {
    keywords: ["ponteggio", "trabattello", "scala portatile"],
    categorie: ["Strutture"],
  },
  {
    keywords: ["escavatore", "gru", "betoniera", "martello demolitore"],
    categorie: ["Macchine", "Fisici", "Strutture"],
  },
  { keywords: ["compressore"], categorie: ["Fisici", "Macchine"] },
  {
    keywords: ["lavastoviglie industriale"],
    categorie: ["Chimici", "Macchine"],
  },
  {
    keywords: [
      "frigorifero industriale",
      "abbattitore",
      "frigorifero espositore",
    ],
    categorie: ["Chimici", "Macchine"],
  },
] as const;

function categoriesImpliedByAttrezzature(
  attrezzature: ReadonlyArray<Attrezzatura>,
): Map<CategoriaRischio, string[]> {
  const result = new Map<CategoriaRischio, string[]>();
  for (const att of attrezzature) {
    const desc = (att.descrizione ?? "").toLowerCase();
    if (!desc) continue;
    for (const rule of EQUIPMENT_RISK_KEYWORDS) {
      if (!rule.keywords.some((k) => desc.includes(k))) continue;
      for (const cat of rule.categorie) {
        const list = result.get(cat) ?? [];
        if (!list.includes(att.descrizione)) list.push(att.descrizione);
        result.set(cat, list);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Ambienti signature (US-1.5 AC3 — kept exported for any caller still
// tracking acknowledgement state).
// ---------------------------------------------------------------------------
export function ambientiSignature(
  ambienti: ReadonlyArray<Ambiente>,
): string {
  return JSON.stringify(
    ambienti
      .map((a) => ({ id: a.id, tipo: (a.tipo ?? "").toLowerCase() }))
      .sort((x, y) => x.id.localeCompare(y.id)),
  );
}

// ---------------------------------------------------------------------------
// Default risk scoring matrix
// Mirrors backend/app/services/reference_data.py DEFAULT_RISK_SCORES.
// ---------------------------------------------------------------------------
const DEFAULT_RISK_SCORES: Record<
  string,
  Record<CategoriaRischio, [number, number]>
> = {
  ufficio: {
    Strutture: [1, 2],
    Macchine: [1, 1],
    Elettrici: [1, 2],
    Incendio: [1, 2],
    Chimici: [1, 1],
    Fisici: [1, 2],
    Biologici: [1, 1],
    Cancerogeni: [1, 1],
    Organizzazione: [1, 1],
    Psicologici: [2, 2],
    Ergonomici: [2, 2],
  },
  magazzino: {
    Strutture: [2, 2],
    Macchine: [2, 3],
    Elettrici: [1, 2],
    Incendio: [2, 3],
    Chimici: [1, 2],
    Fisici: [2, 2],
    Biologici: [1, 1],
    Cancerogeni: [1, 1],
    Organizzazione: [2, 2],
    Psicologici: [1, 1],
    Ergonomici: [2, 3],
  },
  produzione: {
    Strutture: [2, 2],
    Macchine: [2, 3],
    Elettrici: [2, 3],
    Incendio: [2, 3],
    Chimici: [2, 3],
    Fisici: [2, 3],
    Biologici: [1, 2],
    Cancerogeni: [1, 3],
    Organizzazione: [2, 2],
    Psicologici: [1, 2],
    Ergonomici: [2, 3],
  },
  officina: {
    Strutture: [2, 2],
    Macchine: [2, 3],
    Elettrici: [2, 3],
    Incendio: [2, 3],
    Chimici: [2, 2],
    Fisici: [2, 3],
    Biologici: [1, 1],
    Cancerogeni: [1, 2],
    Organizzazione: [2, 2],
    Psicologici: [1, 2],
    Ergonomici: [2, 3],
  },
  cucina: {
    Strutture: [2, 2],
    Macchine: [2, 2],
    Elettrici: [2, 2],
    Incendio: [2, 3],
    Chimici: [2, 2],
    Fisici: [2, 2],
    Biologici: [2, 2],
    Cancerogeni: [1, 1],
    Organizzazione: [2, 2],
    Psicologici: [2, 2],
    Ergonomici: [2, 2],
  },
  laboratorio: {
    Strutture: [2, 2],
    Macchine: [2, 3],
    Elettrici: [2, 3],
    Incendio: [2, 3],
    Chimici: [2, 3],
    Fisici: [2, 2],
    Biologici: [2, 3],
    Cancerogeni: [2, 3],
    Organizzazione: [2, 2],
    Psicologici: [1, 2],
    Ergonomici: [2, 2],
  },
  esterno: {
    Strutture: [2, 2],
    Macchine: [1, 2],
    Elettrici: [1, 2],
    Incendio: [2, 2],
    Chimici: [1, 1],
    Fisici: [2, 3],
    Biologici: [1, 2],
    Cancerogeni: [1, 1],
    Organizzazione: [2, 2],
    Psicologici: [1, 1],
    Ergonomici: [2, 3],
  },
  negozio: {
    Strutture: [1, 2],
    Macchine: [1, 1],
    Elettrici: [1, 2],
    Incendio: [2, 2],
    Chimici: [1, 1],
    Fisici: [1, 2],
    Biologici: [1, 1],
    Cancerogeni: [1, 1],
    Organizzazione: [1, 2],
    Psicologici: [1, 2],
    Ergonomici: [2, 2],
  },
  altro: {
    Strutture: [1, 2],
    Macchine: [1, 2],
    Elettrici: [1, 2],
    Incendio: [1, 2],
    Chimici: [1, 2],
    Fisici: [1, 2],
    Biologici: [1, 2],
    Cancerogeni: [1, 2],
    Organizzazione: [1, 2],
    Psicologici: [1, 2],
    Ergonomici: [1, 2],
  },
};

function getDefaultScores(
  tipo: string | undefined | null,
  categoria: CategoriaRischio,
): [number, number] {
  const bucket = normalizeAmbienteTipo(tipo);
  const matrix = DEFAULT_RISK_SCORES[bucket];
  if (!matrix) return [1, 1];
  return matrix[categoria] ?? [1, 1];
}

function calcIndice(p: number, d: number): number {
  return 2 * d + p;
}

const getLivello = livelloFor;

function getLivelloStyle(livello: string) {
  return RISK_CHIP[livello as LivelloRischio] ?? "";
}

function getIndiceBarColor(livello: string) {
  return RISK_BAR[livello as LivelloRischio] ?? "bg-muted";
}

function initValutazioni(
  ambienteId: string,
  ambienteTipo: string | null | undefined,
  existing: ValutazioneRischio[],
): ValutazioneRischio[] {
  const defaultApplicable = getDefaultApplicable(ambienteTipo);
  return CATEGORIE_RISCHIO.map((cat) => {
    const found = existing.find(
      (v) => v.ambiente_id === ambienteId && v.categoria_rischio === cat,
    );
    if (found) return found;
    const [p, d] = getDefaultScores(ambienteTipo, cat);
    const indice = calcIndice(p, d);
    return {
      id: crypto.randomUUID(),
      ambiente_id: ambienteId,
      categoria_rischio: cat,
      applicabile: defaultApplicable.has(cat),
      pericolo: null,
      condizioni_esposizione: null,
      rischio: null,
      misure_prevenzione: null,
      probabilita_p: p,
      danno_d: d,
      indice_i: indice,
      livello_rischio: getLivello(indice),
    };
  });
}

// ---------------------------------------------------------------------------
// Public component
// ---------------------------------------------------------------------------

export interface RischiEditorProps {
  aziendaId: string;
  ambienti: Ambiente[];
  /** Optional — used to surface equipment-driven risk categories. */
  attrezzature?: Attrezzatura[];
  /** Optional initial valutazioni — e.g. when the parent page already
   *  fetched them. When omitted the editor loads them from the API. */
  initialValutazioni?: ValutazioneRischio[];
  /** Optional change hook so a parent (e.g. wizard) can mirror local edits
   *  into its own state. The editor still drives its own persistence. */
  onChange?: (valutazioni: ValutazioneRischio[]) => void;
}

export function RischiEditor({
  aziendaId,
  ambienti,
  attrezzature = [],
  initialValutazioni,
  onChange,
}: RischiEditorProps) {
  const { apiFetch } = useApi();
  const [selectedAmbienteIndex, setSelectedAmbienteIndex] = useState(0);
  const [mostraTutti, setMostraTutti] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [valutazioni, setValutazioni] = useState<ValutazioneRischio[]>(
    initialValutazioni ?? [],
  );
  const [loadingInitial, setLoadingInitial] = useState(
    initialValutazioni === undefined,
  );

  // Phase 8.3 — AI rischi suggester. Per-ambiente loading flag + last sintesi.
  const [aiLoadingByAmbiente, setAiLoadingByAmbiente] = useState<
    Record<string, boolean>
  >({});
  const [aiSintesiByAmbiente, setAiSintesiByAmbiente] = useState<
    Record<string, string>
  >({});
  // Review step (meeting 2026-09-04): the AI answer is held here until the
  // operator applies it. Categories the AI would exclude are listed in
  // their own group with the motivazione, and any of them can be kept
  // before applying — the "rischi esclusi con ripristino" table.
  const [aiProposalByAmbiente, setAiProposalByAmbiente] = useState<
    Record<string, AiRischiProposal>
  >({});
  const [aiProposalSelection, setAiProposalSelection] = useState<
    Record<string, Record<string, boolean>>
  >({});

  const saveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const pendingPayloadsRef = useRef<
    Map<string, { items: Array<Record<string, unknown>> }>
  >(new Map());

  const [pericoliSummaries, setPericoliSummaries] = useState<
    Record<string, PericoliSummary>
  >({});
  const handlePericoliSummary = useCallback(
    (rischioId: string, summary: PericoliSummary) => {
      setPericoliSummaries((prev) => {
        const existing = prev[rischioId];
        if (
          existing &&
          existing.applicableCount === summary.applicableCount &&
          existing.maxIndice === summary.maxIndice &&
          existing.maxLivello === summary.maxLivello &&
          existing.totalCount === summary.totalCount
        ) {
          return prev;
        }
        return { ...prev, [rischioId]: summary };
      });
    },
    [],
  );

  type SaveStatus =
    | { kind: "idle" }
    | { kind: "pending" }
    | { kind: "saving" }
    | { kind: "saved"; at: number }
    | { kind: "error"; message: string };
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: "idle" });

  // Load valutazioni from the backend on mount when the parent didn't
  // supply them. Parent-supplied lists win and skip the network round-trip.
  useEffect(() => {
    if (initialValutazioni !== undefined) return;
    let cancelled = false;
    setLoadingInitial(true);
    apiFetch<ValutazioneRischio[]>(`/api/v1/aziende/${aziendaId}/rischi`)
      .then((rows) => {
        if (cancelled) return;
        setValutazioni(rows);
      })
      .catch(() => {
        // Non-fatal — the editor will seed defaults from the matrix.
      })
      .finally(() => {
        if (!cancelled) setLoadingInitial(false);
      });
    return () => {
      cancelled = true;
    };
    // initialValutazioni only matters at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aziendaId, apiFetch]);

  const selectedAmbiente = ambienti[selectedAmbienteIndex];

  const allValutazioni = useMemo(() => {
    const result: ValutazioneRischio[] = [];
    for (const amb of ambienti) {
      result.push(...initValutazioni(amb.id, amb.tipo, valutazioni));
    }
    return result;
  }, [ambienti, valutazioni]);

  const currentValutazioni = useMemo(
    () =>
      selectedAmbiente
        ? allValutazioni.filter((v) => v.ambiente_id === selectedAmbiente.id)
        : [],
    [allValutazioni, selectedAmbiente],
  );

  const impliedByAttrezzature = useMemo(
    () => categoriesImpliedByAttrezzature(attrezzature),
    [attrezzature],
  );

  const categorieVisibili = useMemo<CategoriaRischio[]>(() => {
    if (mostraTutti) return [...CATEGORIE_RISCHIO];
    const ambienteSubset = getCategorieForTipo(selectedAmbiente?.tipo);
    const merged = new Set<CategoriaRischio>(ambienteSubset);
    for (const cat of impliedByAttrezzature.keys()) {
      merged.add(cat);
    }
    return CATEGORIE_RISCHIO.filter((c) => merged.has(c));
  }, [mostraTutti, selectedAmbiente?.tipo, impliedByAttrezzature]);

  const visibleValutazioni = useMemo(() => {
    const setVis = new Set<string>(categorieVisibili);
    return currentValutazioni.filter((v) =>
      setVis.has(v.categoria_rischio as CategoriaRischio),
    );
  }, [currentValutazioni, categorieVisibili]);

  const getEffective = useCallback(
    (val: ValutazioneRischio): { indice: number; livello: LivelloRischio } => {
      const childSummary = pericoliSummaries[val.id];
      if (
        childSummary &&
        childSummary.applicableCount > 0 &&
        childSummary.maxIndice != null &&
        childSummary.maxLivello != null
      ) {
        return {
          indice: childSummary.maxIndice,
          livello: childSummary.maxLivello,
        };
      }
      const p = val.probabilita_p ?? 1;
      const d = val.danno_d ?? 1;
      const indice = calcIndice(p, d);
      return { indice, livello: getLivello(indice) };
    },
    [pericoliSummaries],
  );

  const summary = useMemo(() => {
    const applicabiliRows = visibleValutazioni.filter((v) => v.applicabile);
    const total = visibleValutazioni.length;
    const selected = applicabiliRows.length;

    let gravissimo = 0;
    let grave = 0;
    let modesto = 0;
    let accettabile = 0;

    for (const v of applicabiliRows) {
      const { livello } = getEffective(v);
      if (livello === "GRAVISSIMO") gravissimo += 1;
      else if (livello === "GRAVE") grave += 1;
      else if (livello === "MODESTO") modesto += 1;
      else accettabile += 1;
    }

    return { total, selected, gravissimo, grave, modesto, accettabile };
  }, [visibleValutazioni, getEffective]);

  // BUG-1 — refs let the debounced save's reconciliation read the latest
  // state instead of a stale closure (see step-rischi.tsx commit history).
  const apiFetchRef = useRef(apiFetch);
  const aziendaIdRef = useRef(aziendaId);
  const allValutazioniRef = useRef(allValutazioni);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    apiFetchRef.current = apiFetch;
    aziendaIdRef.current = aziendaId;
    allValutazioniRef.current = allValutazioni;
    onChangeRef.current = onChange;
  });

  const updateLocalValutazioni = useCallback(
    (next: ValutazioneRischio[]) => {
      setValutazioni(next);
      onChangeRef.current?.(next);
    },
    [],
  );

  const scheduleAmbienteSave = useCallback(
    (ambienteId: string, rows: ValutazioneRischio[]) => {
      const timers = saveTimersRef.current;
      const pending = pendingPayloadsRef.current;
      const existing = timers.get(ambienteId);
      if (existing) clearTimeout(existing);

      const payload = {
        items: rows.map((r) => ({
          id: r.id,
          categoria_rischio: r.categoria_rischio,
          applicabile: r.applicabile,
          pericolo: r.pericolo ?? null,
          condizioni_esposizione: r.condizioni_esposizione ?? null,
          rischio: r.rischio ?? null,
          misure_prevenzione: r.misure_prevenzione ?? null,
          probabilita_p: r.probabilita_p ?? null,
          danno_d: r.danno_d ?? null,
        })),
      };
      pending.set(ambienteId, payload);
      setSaveStatus({ kind: "pending" });

      const handle = setTimeout(async () => {
        timers.delete(ambienteId);
        pending.delete(ambienteId);
        setSaveStatus({ kind: "saving" });
        try {
          const saved = await apiFetchRef.current<ValutazioneRischio[]>(
            `/api/v1/aziende/${aziendaIdRef.current}/ambienti/${ambienteId}/rischi/batch`,
            { method: "POST", body: JSON.stringify(payload) },
          );
          const byCat = new Map(saved.map((s) => [s.categoria_rischio, s]));
          const reconciled = allValutazioniRef.current.map((v) => {
            if (v.ambiente_id !== ambienteId) return v;
            const s = byCat.get(v.categoria_rischio);
            return s ? { ...v, id: s.id } : v;
          });
          setValutazioni(reconciled);
          onChangeRef.current?.(reconciled);
          setSaveStatus({ kind: "saved", at: Date.now() });
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : "Errore nel salvataggio delle valutazioni rischio";
          toast.error(message);
          setSaveStatus({ kind: "error", message });
        }
      }, 800);
      timers.set(ambienteId, handle);
    },
    [],
  );

  // Flush pending saves on unmount so navigating away doesn't drop edits.
  useEffect(() => {
    const timers = saveTimersRef.current;
    const pending = pendingPayloadsRef.current;
    return () => {
      for (const [ambienteId, payload] of pending) {
        const handle = timers.get(ambienteId);
        if (handle) clearTimeout(handle);
        void apiFetchRef
          .current(
            `/api/v1/aziende/${aziendaIdRef.current}/ambienti/${ambienteId}/rischi/batch`,
            { method: "POST", body: JSON.stringify(payload) },
          )
          .catch(() => {
            /* fire-and-forget */
          });
      }
      pending.clear();
      timers.clear();
    };
  }, []);

  const updateValutazione = useCallback(
    (valId: string, fields: Partial<ValutazioneRischio>) => {
      const updated = allValutazioni.map((v) => {
        if (v.id !== valId) return v;
        const merged = { ...v, ...fields };
        if ("probabilita_p" in fields || "danno_d" in fields) {
          const p = merged.probabilita_p ?? 1;
          const d = merged.danno_d ?? 1;
          const indice = calcIndice(p, d);
          merged.indice_i = indice;
          merged.livello_rischio = getLivello(indice);
        }
        return merged;
      });
      updateLocalValutazioni(updated);

      const touched = updated.find((v) => v.id === valId);
      if (touched) {
        const ambienteRows = updated.filter(
          (v) => v.ambiente_id === touched.ambiente_id,
        );
        scheduleAmbienteSave(touched.ambiente_id, ambienteRows);
      }
    },
    [allValutazioni, scheduleAmbienteSave, updateLocalValutazioni],
  );

  // Ask the AI and hold the answer for review. Nothing is written until the
  // operator presses "Applica" in the proposal panel (meeting 2026-09-04:
  // the categories the AI excludes must be visible and restorable, not
  // silently unticked).
  // `fromPhotos` grounds the proposal in the ambiente's sopralluogo photos
  // (segnalazione 2026-10-02); both land in the same review panel.
  const fetchAIRischi = useCallback(async (fromPhotos = false) => {
    if (!selectedAmbiente) return;
    const ambienteId = selectedAmbiente.id;
    setAiLoadingByAmbiente((prev) => ({ ...prev, [ambienteId]: true }));
    try {
      // Literal paths, so the feature map can see both call sites.
      const url = fromPhotos
        ? `/api/v1/aziende/${aziendaId}/ambienti/${ambienteId}/rischi/suggerisci-da-foto`
        : `/api/v1/aziende/${aziendaId}/ambienti/${ambienteId}/rischi/suggerisci`;
      const response = await apiFetch<AiRischiProposal>(url, { method: "POST" });
      setAiProposalByAmbiente((prev) => ({ ...prev, [ambienteId]: response }));
      // Every proposed change starts selected; the operator unticks what
      // they disagree with. Unticking an exclusion keeps the category as it
      // is today — that is the "ripristina".
      setAiProposalSelection((prev) => ({
        ...prev,
        [ambienteId]: Object.fromEntries(
          response.items.map((i) => [i.categoria_rischio, true]),
        ),
      }));
      const esclusi = response.items.filter((i) => !i.applicabile).length;
      const fonte = fromPhotos ? "Proposta AI dalle foto" : "Proposta AI";
      toast.info(
        esclusi > 0
          ? `${fonte} pronta: ${response.items.length - esclusi} categorie applicabili, ${esclusi} escluse. Controlla e applica.`
          : `${fonte} pronta: ${response.items.length} categorie. Controlla e applica.`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Errore nella generazione AI",
      );
    } finally {
      setAiLoadingByAmbiente((prev) => ({ ...prev, [ambienteId]: false }));
    }
  }, [apiFetch, aziendaId, selectedAmbiente]);

  const discardAIProposal = useCallback((ambienteId: string) => {
    setAiProposalByAmbiente((prev) => {
      const next = { ...prev };
      delete next[ambienteId];
      return next;
    });
  }, []);

  // Apply only the ticked categories of the held proposal to the rows of
  // that ambiente, then save — the merge the button used to do on its own.
  const applyAIProposal = useCallback(
    (ambienteId: string) => {
      const proposal = aiProposalByAmbiente[ambienteId];
      if (!proposal) return;
      const selection = aiProposalSelection[ambienteId] ?? {};
      const byCat = new Map(
        proposal.items
          .filter((s) => selection[s.categoria_rischio] !== false)
          .map((s) => [s.categoria_rischio, s]),
      );
      let mergedCount = 0;
      let keptCount = 0;
      const updated = allValutazioni.map((v) => {
        if (v.ambiente_id !== ambienteId) return v;
        const ai = byCat.get(v.categoria_rischio);
        if (!ai) {
          if (proposal.items.some((s) => s.categoria_rischio === v.categoria_rischio)) {
            keptCount += 1;
          }
          return v;
        }
        const p = ai.probabilita_p;
        const d = ai.danno_d;
        const indice = calcIndice(p, d);
        mergedCount += 1;
        return {
          ...v,
          applicabile: ai.applicabile,
          pericolo:
            v.pericolo && v.pericolo.trim().length > 0
              ? v.pericolo
              : ai.pericolo || null,
          probabilita_p: p,
          danno_d: d,
          indice_i: indice,
          livello_rischio: getLivello(indice),
        };
      });
      updateLocalValutazioni(updated);
      const ambienteRows = updated.filter((v) => v.ambiente_id === ambienteId);
      scheduleAmbienteSave(ambienteId, ambienteRows);
      setAiSintesiByAmbiente((prev) => ({
        ...prev,
        [ambienteId]: proposal.sintesi,
      }));
      discardAIProposal(ambienteId);
      toast.success(
        keptCount > 0
          ? `AI applicata: ${mergedCount} categorie aggiornate, ${keptCount} lasciate come sono.`
          : `AI applicata: ${mergedCount} categorie aggiornate.`,
      );
    },
    [
      aiProposalByAmbiente,
      aiProposalSelection,
      allValutazioni,
      discardAIProposal,
      scheduleAmbienteSave,
      updateLocalValutazioni,
    ],
  );

  const applyDefaults = useCallback(() => {
    if (!selectedAmbiente) return;
    const updated = allValutazioni.map((v) => {
      if (v.ambiente_id !== selectedAmbiente.id) return v;
      const [p, d] = getDefaultScores(
        selectedAmbiente.tipo,
        v.categoria_rischio as CategoriaRischio,
      );
      const indice = calcIndice(p, d);
      return {
        ...v,
        probabilita_p: p,
        danno_d: d,
        indice_i: indice,
        livello_rischio: getLivello(indice),
      };
    });
    updateLocalValutazioni(updated);
    const ambienteRows = updated.filter(
      (v) => v.ambiente_id === selectedAmbiente.id,
    );
    scheduleAmbienteSave(selectedAmbiente.id, ambienteRows);
  }, [
    allValutazioni,
    selectedAmbiente,
    scheduleAmbienteSave,
    updateLocalValutazioni,
  ]);

  // Segnalazione 2026-10-02: at the start of each ambiente's evaluation the
  // operator acknowledges that every risk needs their own manual judgement.
  // Once per ambiente per browser session, so it returns on the next visit.
  const disclaimer = useOnceNotice(
    !loadingInitial && selectedAmbiente
      ? `n2o:rischi-disclaimer:${selectedAmbiente.id}`
      : null,
    "session",
  );

  if (ambienti.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-input bg-muted/30 py-12">
        <AlertTriangle className="mb-2 h-6 w-6 text-muted-foreground" />
        <p className="text-sm text-on-surface-variant">
          Aggiungi almeno un ambiente di lavoro prima di procedere con la
          valutazione dei rischi.
        </p>
      </div>
    );
  }

  if (loadingInitial) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        <span className="text-sm text-muted-foreground">
          Caricamento valutazioni…
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <NoticeDialog
        open={disclaimer.open}
        onAcknowledge={disclaimer.acknowledge}
        title={`Valutazione dei rischi — ${selectedAmbiente?.nome ?? "ambiente"}`}
        confirmLabel="Ho letto, procedo"
        icon={AlertTriangle}
      >
        <p>
          Tutti i rischi individuati all&apos;interno della piattaforma devono
          essere preventivamente ed espressamente oggetto di valutazione
          manuale da parte dell&apos;operatore umano preposto.
        </p>
        <p>
          La valutazione generata dai sistemi di intelligenza artificiale ha
          carattere meramente indicativo e di supporto e non sostituisce in
          alcun caso l&apos;analisi, il giudizio e la decisione finale
          dell&apos;operatore.
        </p>
      </NoticeDialog>
      {/* Ambiente selector */}
      <div>
        <div className="space-y-3">
          <Label>Seleziona ambiente</Label>
          <div className="flex flex-wrap gap-2">
            {ambienti.map((amb, idx) => (
              <button
                key={amb.id}
                type="button"
                aria-pressed={idx === selectedAmbienteIndex}
                onClick={() => setSelectedAmbienteIndex(idx)}
                className={cn(
                  "min-h-9 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  idx === selectedAmbienteIndex
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-foreground hover:bg-muted",
                )}
              >
                {amb.nome || `Ambiente ${idx + 1}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Risk table */}
      <Card>
        <CardHeader className="flex flex-col gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base">
              {selectedAmbiente?.nome || "Ambiente"}
              {selectedAmbiente?.tipo ? ` (${selectedAmbiente.tipo})` : ""}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <span>
                {mostraTutti
                  ? "Stai vedendo tutte le 11 categorie di rischio."
                  : `Categorie filtrate per ${canonicalTipoLabel(
                      normalizeAmbienteTipo(selectedAmbiente?.tipo),
                    )}.`}
              </span>
              <SaveStatusBadge status={saveStatus} />
            </CardDescription>
          </div>
          {/* The view filter, then the actions; they stack on a phone. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-13 font-medium text-muted-foreground">
              <input
                type="checkbox"
                checked={mostraTutti}
                onChange={(e) => setMostraTutti(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Mostra tutti i rischi
            </label>
            <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => fetchAIRischi(false)}
              disabled={
                !selectedAmbiente ||
                aiLoadingByAmbiente[selectedAmbiente.id] === true
              }
              className="border-[rgba(124,58,237,0.34)] text-[#5b21b6] hover:bg-[rgba(124,58,237,0.08)]"
            >
              {selectedAmbiente &&
              aiLoadingByAmbiente[selectedAmbiente.id] ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Analisi...
                </>
              ) : (
                <>
                  <Sparkles className="mr-1.5 h-4 w-4" />
                  Suggerisci con AI
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => fetchAIRischi(true)}
              disabled={
                !selectedAmbiente ||
                aiLoadingByAmbiente[selectedAmbiente.id] === true
              }
              title="Proposta basata sulle foto dell'ambiente caricate nel sopralluogo"
              className="border-[rgba(124,58,237,0.34)] text-[#5b21b6] hover:bg-[rgba(124,58,237,0.08)]"
            >
              <Camera className="mr-1.5 h-4 w-4" />
              Suggerisci dalle foto
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetDialogOpen(true)}
            >
              Reset al default
            </Button>
            </div>
          </div>
        </CardHeader>
        {/* Drop the inner CardContent padding so the table stretches edge-to-
            edge on the standalone page (feedback #5). The header above keeps
            its standard padding, so the toolbar still breathes. */}
        <CardContent className="p-0 sm:p-0">
          <div className="space-y-4 px-5 pb-5">
            {/* Review step for the AI proposal (meeting 2026-09-04): the
                categories it would exclude are listed with the motivazione
                and can be kept before anything is applied. */}
            {selectedAmbiente &&
              aiProposalByAmbiente[selectedAmbiente.id] &&
              (() => {
                const ambienteId = selectedAmbiente.id;
                const proposal = aiProposalByAmbiente[ambienteId];
                const selection = aiProposalSelection[ambienteId] ?? {};
                const applicabili = proposal.items.filter((i) => i.applicabile);
                const esclusi = proposal.items.filter((i) => !i.applicabile);
                const toggle = (cat: string) =>
                  setAiProposalSelection((prev) => ({
                    ...prev,
                    [ambienteId]: {
                      ...(prev[ambienteId] ?? {}),
                      [cat]: !(prev[ambienteId]?.[cat] ?? true),
                    },
                  }));
                const renderRow = (item: AiRischiProposalItem) => (
                  <li
                    key={item.categoria_rischio}
                    className="flex items-start gap-2 rounded border bg-background px-2 py-1.5"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-3.5 w-3.5 accent-primary"
                      checked={selection[item.categoria_rischio] !== false}
                      onChange={() => toggle(item.categoria_rischio)}
                      aria-label={
                        item.applicabile
                          ? `Applica la proposta per ${item.categoria_rischio}`
                          : `Accetta l'esclusione di ${item.categoria_rischio}`
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">
                          {item.categoria_rischio}
                        </span>
                        {item.applicabile ? (
                          <Badge variant="outline" className="text-13">
                            P {item.probabilita_p} · D {item.danno_d} · I{" "}
                            {calcIndice(item.probabilita_p, item.danno_d)}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-13">
                            escluso
                          </Badge>
                        )}
                      </div>
                      {item.applicabile && item.pericolo && (
                        <div className="text-13">{item.pericolo}</div>
                      )}
                      {item.motivazione && (
                        <div className="text-13 text-muted-foreground">
                          {item.motivazione}
                        </div>
                      )}
                    </div>
                  </li>
                );
                return (
                  <div
                    className={cn(
                      "space-y-3 rounded-lg border p-3 text-13",
                      TONE_SURFACE.ai,
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-medium">
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.9} />
                          Proposta AI da confermare
                        </div>
                        {proposal.sintesi && (
                          <p className="mt-0.5 text-13 text-muted-foreground">
                            {proposal.sintesi}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => applyAIProposal(ambienteId)}
                        >
                          <Check className="mr-1 h-3.5 w-3.5" />
                          Applica selezionate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => discardAIProposal(ambienteId)}
                        >
                          Scarta
                        </Button>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 font-medium">
                        Categorie applicabili ({applicabili.length})
                      </div>
                      <ul className="space-y-1">{applicabili.map(renderRow)}</ul>
                    </div>
                    {esclusi.length > 0 && (
                      <div>
                        <div className="mb-1 font-medium">
                          Rischi esclusi dall&apos;AI ({esclusi.length})
                        </div>
                        <p className="mb-1 text-13 text-muted-foreground">
                          Spunta = accetti l&apos;esclusione. Togli la spunta per
                          ripristinare la categoria così com&apos;è oggi.
                        </p>
                        <ul className="space-y-1">{esclusi.map(renderRow)}</ul>
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Phase 8.3 — AI sintesi banner for the current ambiente */}
            {selectedAmbiente && aiSintesiByAmbiente[selectedAmbiente.id] && (
              <Callout
                tone="info"
                className={cn("text-13", TONE_SURFACE.ai)}
                icon={<Sparkles className="h-3.5 w-3.5" strokeWidth={1.9} />}
              >
                {aiSintesiByAmbiente[selectedAmbiente.id]}
              </Callout>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-13">
              <div className="font-medium">
                {summary.selected} di {summary.total} rischi selezionati
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SummaryChip count={summary.gravissimo} livello="GRAVISSIMO" />
                <SummaryChip count={summary.grave} livello="GRAVE" />
                <SummaryChip count={summary.modesto} livello="MODESTO" />
                <SummaryChip
                  count={summary.accettabile}
                  livello="ACCETTABILE"
                />
              </div>
            </div>
          </div>

          <div className="px-5 pb-5">
            {/* Not a <table>: below `xl` a category is a two-line block (name,
                result and switch, then P and D), and a <tr> laid out that way
                loses its table semantics in the browser. The roles keep it a
                table for assistive technology at every width. */}
            <div
              role="table"
              aria-label={`Valutazione dei rischi: ${selectedAmbiente?.nome || "ambiente"}`}
              className="text-13 text-label"
            >
              <div
                role="rowgroup"
                className="hidden border-b border-border xl:block"
              >
                <div role="row" className={cn("grid items-center", RISK_COLS)}>
                  <RiskColumnHead>
                    Categoria rischio
                    <HelpTooltip text="Macro-categoria del pericolo (es. Macchine, Elettrici, Chimici). Selezionata dalla libreria N2O in base al tipo di ambiente e alle attrezzature presenti." />
                  </RiskColumnHead>
                  <RiskColumnHead center>
                    Applicabile
                    <HelpTooltip text="Attiva se la categoria di rischio è presente in questo ambiente. Se non è attiva, la riga viene esclusa dal DVR." />
                  </RiskColumnHead>
                  <RiskColumnHead center>
                    P (Probabilità)
                    <HelpTooltip text="Probabilità del danno (1-4): 1 Bassa, 2 Medio-Bassa, 3 Medio-Alta, 4 Elevata. Considera frequenza di esposizione e misure già in atto." />
                  </RiskColumnHead>
                  <RiskColumnHead center>
                    D (Danno)
                    <HelpTooltip text="Magnitudo del danno (1-4): 1 Trascurabile, 2 Modesta, 3 Notevole, 4 Ingente. Valuta la gravità del peggior infortunio plausibile." />
                  </RiskColumnHead>
                  <RiskColumnHead center>
                    I (Indice)
                    <HelpTooltip text="Indice di rischio: I = 2·D + P (formula N2O, non standard P×D). Range 3-12. Il danno pesa il doppio della probabilità." />
                  </RiskColumnHead>
                  <RiskColumnHead center>
                    Livello
                    <HelpTooltip text="Bande dell'indice: 3-4 Accettabile, 5-6 Modesto, 7-8 Grave, 9-12 Gravissimo. Determina la priorità delle misure di prevenzione." />
                  </RiskColumnHead>
                </div>
              </div>

              {visibleValutazioni.map((val) => {
                const p = val.probabilita_p ?? 1;
                const d = val.danno_d ?? 1;
                const childSummary = pericoliSummaries[val.id];
                const hasChildren =
                  !!childSummary && childSummary.applicableCount > 0;
                const { indice, livello } = getEffective(val);
                const long = CATEGORIA_LONG[val.categoria_rischio];
                const showPericoli =
                  val.applicabile && Boolean(val.id) && Boolean(long);
                const labels = riskRowLabels(val.categoria_rischio);
                const reasons = impliedByAttrezzature.get(
                  val.categoria_rischio as CategoriaRischio,
                );

                return (
                  <div
                    key={val.id}
                    role="rowgroup"
                    className="border-b border-border last:border-b-0"
                  >
                    <div
                      role="row"
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2.5 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] xl:gap-0 xl:py-0",
                        RISK_COLS,
                      )}
                    >
                      <div
                        role="rowheader"
                        className={cn(
                          "col-start-1 row-start-1 flex min-w-0 flex-col items-start gap-1 text-sm font-medium break-words sm:col-[1_/_span_2] xl:col-auto xl:row-auto xl:px-3 xl:py-3",
                          val.applicabile
                            ? "text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        <span>{val.categoria_rischio}</span>
                        {reasons && reasons.length > 0 && (
                          <span
                            title={`Aggiunta perché hai dichiarato: ${reasons.join(", ")}`}
                            className={cn(
                              "inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                              TONE_CHIP.warning,
                            )}
                          >
                            <Wrench className="h-3 w-3" aria-hidden />
                            Da attrezzature
                          </span>
                        )}
                      </div>

                      <div
                        role="cell"
                        className="col-start-3 row-start-1 flex justify-end xl:col-auto xl:row-auto xl:justify-center xl:px-3"
                      >
                        <RiskSwitch
                          checked={val.applicabile}
                          label={labels.applicabile}
                          onChange={(next) =>
                            updateValutazione(val.id, { applicabile: next })
                          }
                        />
                      </div>

                      {/* P and D: the second line below `xl`, two columns of
                          the table from `xl` (the wrapper steps aside). On a
                          phone they fill the line; from `sm` the result
                          follows them on it. */}
                      <div
                        className={cn(
                          val.applicabile
                            ? "col-span-full row-start-2 grid grid-cols-1 gap-x-3 gap-y-2 min-[360px]:grid-cols-2 sm:col-[1_/_span_1] sm:flex sm:gap-x-6 xl:contents"
                            : "hidden xl:contents",
                        )}
                      >
                        <div
                          role="cell"
                          className="flex items-center gap-2 xl:justify-center xl:px-3 xl:py-3"
                        >
                          {val.applicabile ? (
                            <>
                              <span
                                aria-hidden
                                className="w-3 shrink-0 text-13 font-semibold text-muted-foreground xl:hidden"
                              >
                                P
                              </span>
                              <PDSegmented
                                value={p}
                                onChange={(next) =>
                                  updateValutazione(val.id, {
                                    probabilita_p: next,
                                  })
                                }
                                ariaLabel={labels.probabilita}
                                disabledByChildren={hasChildren}
                              />
                            </>
                          ) : (
                            <DashCell />
                          )}
                        </div>
                        <div
                          role="cell"
                          className="flex items-center gap-2 xl:justify-center xl:px-3 xl:py-3"
                        >
                          {val.applicabile ? (
                            <>
                              <span
                                aria-hidden
                                className="w-3 shrink-0 text-13 font-semibold text-muted-foreground xl:hidden"
                              >
                                D
                              </span>
                              <PDSegmented
                                value={d}
                                onChange={(next) =>
                                  updateValutazione(val.id, { danno_d: next })
                                }
                                ariaLabel={labels.danno}
                                disabledByChildren={hasChildren}
                              />
                            </>
                          ) : (
                            <DashCell />
                          )}
                        </div>
                      </div>

                      {/* Index and level: beside the name on a phone, after
                          P and D from `sm`, the last two columns from `xl`. */}
                      <div
                        className={cn(
                          val.applicabile
                            ? "col-start-2 row-start-1 flex items-center gap-2 sm:row-start-2 sm:pl-3 xl:contents"
                            : "hidden xl:contents",
                        )}
                      >
                        <div
                          role="cell"
                          className="xl:flex xl:flex-col xl:items-center xl:gap-1 xl:px-3 xl:py-2"
                        >
                          {val.applicabile ? (
                            <>
                              <span className="sr-only xl:hidden">Indice </span>
                              <span className="tnum text-base font-semibold text-foreground">
                                {indice}
                              </span>
                              <div className="hidden h-1.5 w-full max-w-[60px] overflow-hidden rounded-full bg-muted xl:block">
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all",
                                    getIndiceBarColor(livello),
                                  )}
                                  style={{ width: `${indiceBarPercent(indice)}%` }}
                                />
                              </div>
                              {hasChildren && (
                                <span
                                  title="Calcolato come massimo dei pericoli di dettaglio"
                                  className="hidden text-13 text-muted-foreground xl:inline"
                                >
                                  Da pericoli
                                </span>
                              )}
                            </>
                          ) : (
                            <DashCell />
                          )}
                        </div>
                        <div
                          role="cell"
                          className="xl:flex xl:justify-center xl:px-3"
                        >
                          {val.applicabile ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                "font-semibold",
                                getLivelloStyle(livello),
                              )}
                            >
                              {RISK_LABEL[livello]}
                            </Badge>
                          ) : (
                            <DashCell />
                          )}
                        </div>
                      </div>

                      {val.applicabile && hasChildren && (
                        <div
                          role="cell"
                          className="col-span-full row-start-3 text-13 text-muted-foreground xl:hidden"
                        >
                          Indice calcolato dai pericoli di dettaglio.
                        </div>
                      )}
                    </div>

                    {showPericoli && (
                      <div role="row">
                        {/* Feedback #16 (2026-05-18): the drill-down holds
                            long Italian strings; they must wrap inside the
                            row instead of widening it. */}
                        <div
                          role="cell"
                          aria-colspan={6}
                          className="w-full min-w-0 break-words"
                        >
                          <PericoliPanel
                            aziendaId={aziendaId}
                            ambienteId={val.ambiente_id}
                            valutazione={val}
                            categoriaLong={long as string}
                            onSummaryChange={handlePericoliSummary}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Legend */}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-13 text-muted-foreground">
              <span className="font-medium">Legenda:</span>
              {RISK_ORDER.map((livello) => (
                <span key={livello} className="flex items-center gap-1">
                  <span
                    className={cn(
                      "inline-block h-2.5 w-2.5 rounded-full",
                      RISK_BAR[livello]
                    )}
                  />
                  {RISK_LABEL[livello]} ({RISK_RANGE[livello]})
                </span>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Reset confirmation dialog */}
      <Dialog
        open={resetDialogOpen}
        onOpenChange={(open) => setResetDialogOpen(open)}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Reset al default</DialogTitle>
            <DialogDescription>
              Sei sicuro? I valori P/D correnti verranno sovrascritti con i
              valori predefiniti per il tipo
              {selectedAmbiente?.tipo ? ` "${selectedAmbiente.tipo}"` : ""}.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setResetDialogOpen(false)}
            >
              Annulla
            </Button>
            <Button
              onClick={() => {
                applyDefaults();
                setResetDialogOpen(false);
              }}
            >
              Conferma Reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------

interface PDSegmentedProps {
  value: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  disabledByChildren?: boolean;
}

function PDSegmented({
  value,
  onChange,
  ariaLabel,
  disabledByChildren,
}: PDSegmentedProps) {
  const first = PD_VALUES[0];
  const last = PD_VALUES[PD_VALUES.length - 1];
  // One tab stop for the group: the chosen value (the first one if the stored
  // value is out of range, so the group can always be reached).
  const tabbable = Math.min(Math.max(value, first), last);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextChoice(value, event.key, first, last);
    if (next === null) return;
    event.preventDefault();
    if (next !== value) onChange(next);
    const group = event.currentTarget.parentElement;
    (group?.children[next - first] as HTMLElement | undefined)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "flex w-full items-center gap-0.5 rounded-md border border-border bg-background p-0.5 sm:w-fit",
        disabledByChildren && "opacity-50",
      )}
    >
      {PD_VALUES.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          tabIndex={n === tabbable ? 0 : -1}
          onClick={() => onChange(n)}
          onKeyDown={onKeyDown}
          className={cn(
            "tnum h-9 min-w-0 flex-1 rounded-sm text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary sm:w-9 sm:flex-none xl:h-8 xl:w-8",
            value === n
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted",
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/**
 * The "Applicabile" switch. The track is 24 by 40px; the button around it is
 * 36px tall so it can be hit on a tablet on site.
 */
function RiskSwitch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="inline-flex h-9 w-12 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
    >
      <span
        className={cn(
          "inline-flex h-6 w-10 items-center rounded-full transition-colors",
          // Off is a mid grey, not a pale one: the track has to stay visible
          // against the white panel (3:1) to read as a control.
          checked ? "bg-primary" : "bg-muted-foreground/80",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 rounded-full bg-white transition-transform",
            checked ? "translate-x-5" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}

function RiskColumnHead({
  center,
  children,
}: {
  center?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="columnheader"
      className={cn(
        // The help button keeps its 24px target even when the label is long.
        "flex h-11 items-center gap-1.5 px-3 text-xs font-semibold tracking-wider whitespace-nowrap text-muted-foreground uppercase [&>button]:shrink-0",
        center && "justify-center",
      )}
    >
      {children}
    </div>
  );
}

function DashCell() {
  return <div className="text-center text-13 text-muted-foreground">—</div>;
}

interface SummaryChipProps {
  count: number;
  livello: LivelloRischio;
}

function SummaryChip({ count, livello }: SummaryChipProps) {
  const label = (() => {
    switch (livello) {
      case "GRAVISSIMO":
        return "Gravissimo";
      case "GRAVE":
        return "Grave";
      case "MODESTO":
        return "Modesto";
      case "ACCETTABILE":
        return "Accettabile";
    }
  })();
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-semibold",
        count === 0
          ? "border-muted bg-muted/30 text-muted-foreground"
          : getLivelloStyle(livello),
      )}
    >
      {count} {label}
    </Badge>
  );
}

type SaveStatus =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string };

function SaveStatusBadge({ status }: { status: SaveStatus }) {
  if (status.kind === "idle") return null;
  if (status.kind === "pending" || status.kind === "saving") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        Salvataggio…
      </span>
    );
  }
  if (status.kind === "error") {
    return (
      <span
        title={status.message}
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
          TONE_CHIP.danger
        )}
      >
        <CloudOff className="h-2.5 w-2.5" />
        Salvataggio fallito
      </span>
    );
  }
  const time = new Date(status.at).toLocaleTimeString("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        TONE_CHIP.success
      )}
    >
      <Check className="h-2.5 w-2.5" />
      Salvato {time}
    </span>
  );
}
