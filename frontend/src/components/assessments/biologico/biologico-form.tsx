"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  DpiUtilizzatiCard,
  MalattieContraibiliCard,
  type AgenteBiologico,
} from "./biologico-malattie-dpi";
import { biologicoReady } from "./biologico-load";

// ---------------------------------------------------------------------------
// Types & constants — mirror backend/app/services/document_generator/
// reference_data_biologico.py so the UI can render and classify instantly.
// The server endpoint GET /api/v1/calculate/biologico-checklist is the source
// of truth and is re-fetched whenever the sector changes.
// ---------------------------------------------------------------------------

export type Settore = "alimentare" | "asilo" | "dentisti";
export type Risposta = "SI" | "NO" | "NA";
export type Criticita = "alta" | "media" | "bassa";
export type LivelloRischio = "BASSO" | "MEDIO" | "ALTO";

export interface ChecklistItem {
  id: string;
  descrizione: string;
  criticita: Criticita;
}

export interface RispostaEntry {
  id: string;
  risposta: Risposta;
}

export interface BiologicoState {
  settore: Settore;
  risposte: Record<string, Risposta>;
  protocolloSanitario: string;
  agenti: AgenteBiologico[];
  dpi: string[];
}

/** Agenti and DPI already saved on the server for a settore. */
export interface BiologicoSaved {
  agenti?: Partial<AgenteBiologico>[];
  dpi?: string[];
}

interface SectorDefaults {
  agenti: AgenteBiologico[];
  dpi: string[];
}

export interface BiologicoResult {
  noWeight: number;
  maxWeight: number;
  ratio: number;
  livello: LivelloRischio;
  unanswered: string[];
}

const CRITICITA_WEIGHTS: Record<Criticita, number> = {
  alta: 3,
  media: 2,
  bassa: 1,
};

const SETTORE_META: Record<Settore, { label: string; normativa: string }> = {
  alimentare: {
    label: "Alimentare",
    normativa: "Reg. CE 852/2004 + HACCP",
  },
  asilo: {
    label: "Asilo nido / scuola infanzia",
    normativa: "D.Lgs. 81/2008 Titolo X + linee guida ISS",
  },
  dentisti: {
    label: "Studio odontoiatrico",
    normativa: "D.Lgs. 81/2008 Titolo X + precauzioni standard",
  },
};

const CRITICITA_BADGE: Record<Criticita, string> = {
  alta: "bg-[rgba(239,68,68,0.16)] text-danger-ink ring-[rgba(239,68,68,0.34)]",
  media: "bg-[rgba(245,158,11,0.18)] text-warning-ink ring-[rgba(245,158,11,0.36)]",
  bassa: "bg-[rgba(21,190,83,0.16)] text-success-ink ring-[rgba(21,190,83,0.34)]",
};

const CRITICITA_LABEL: Record<Criticita, string> = {
  alta: "Alta",
  media: "Media",
  bassa: "Bassa",
};

const BAND_CLASS: Record<LivelloRischio, string> = {
  BASSO: "bg-[rgba(21,190,83,0.16)] text-success-ink ring-[rgba(21,190,83,0.34)]",
  MEDIO: "bg-[rgba(245,158,11,0.18)] text-warning-ink ring-[rgba(245,158,11,0.36)]",
  ALTO: "bg-[rgba(239,68,68,0.16)] text-danger-ink ring-[rgba(239,68,68,0.34)]",
};

// ---------------------------------------------------------------------------
// Scoring — same thresholds as backend/reference_data_biologico.py
// ---------------------------------------------------------------------------

export function computeBiologico(
  items: ChecklistItem[],
  risposte: Record<string, Risposta>,
): BiologicoResult {
  let noWeight = 0;
  let maxWeight = 0;
  const unanswered: string[] = [];

  for (const item of items) {
    const weight = CRITICITA_WEIGHTS[item.criticita];
    const answer = risposte[item.id];
    if (!answer) {
      unanswered.push(item.id);
      maxWeight += weight;
      continue;
    }
    if (answer === "NA") continue; // Excluded from denominator
    maxWeight += weight;
    if (answer === "NO") noWeight += weight;
  }

  const ratio = maxWeight > 0 ? noWeight / maxWeight : 0;
  let livello: LivelloRischio;
  if (ratio >= 0.4) livello = "ALTO";
  else if (ratio >= 0.15) livello = "MEDIO";
  else livello = "BASSO";

  return {
    noWeight,
    maxWeight,
    ratio: Math.round(ratio * 10000) / 10000,
    livello,
    unanswered,
  };
}

// ---------------------------------------------------------------------------
// API fetch — checklist catalog
// ---------------------------------------------------------------------------

async function fetchChecklist(
  settore: Settore,
): Promise<{ items: ChecklistItem[]; defaults: SectorDefaults }> {
  const apiUrl =
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  let token: string | null = null;
  try {
    const s = await fetch("/api/auth/session");
    const session = await s.json();
    token = session?.accessToken ?? null;
  } catch {
    /* unauth fallback */
  }
  const res = await fetch(
    `${apiUrl}/api/v1/calculate/biologico-checklist?settore=${settore}`,
    {
      headers: token
        ? { Authorization: `Bearer ${token}` }
        : undefined,
    },
  );
  if (!res.ok) throw new Error(`Checklist non disponibile (HTTP ${res.status})`);
  const body = (await res.json()) as {
    settore: Settore;
    items: ChecklistItem[];
    agenti?: AgenteBiologico[];
    dpi?: string[];
  };
  return {
    items: body.items,
    defaults: { agenti: body.agenti ?? [], dpi: body.dpi ?? [] },
  };
}

/** Fill sintomi/cura missing on agenti saved before they existed. */
function completeAgenti(
  saved: Partial<AgenteBiologico>[],
  defaults: AgenteBiologico[],
): AgenteBiologico[] {
  const byNome = new Map(defaults.map((a) => [a.nome, a]));
  return saved.map((a) => {
    const ref = byNome.get(a.nome ?? "");
    return {
      nome: a.nome ?? "",
      gruppo: a.gruppo ?? ref?.gruppo ?? "",
      via: a.via ?? ref?.via ?? "",
      patologia: a.patologia || ref?.patologia || "",
      sintomi: a.sintomi || ref?.sintomi || "",
      cura: a.cura || ref?.cura || "",
    };
  });
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function LivelloBadge({
  livello,
  className,
}: {
  livello: LivelloRischio;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 transition-colors",
        BAND_CLASS[livello],
        className,
      )}
    >
      {livello}
    </span>
  );
}

function CriticitaBadge({ criticita }: { criticita: Criticita }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ring-1",
        CRITICITA_BADGE[criticita],
      )}
    >
      {CRITICITA_LABEL[criticita]}
    </span>
  );
}

function AnswerButton({
  label,
  active,
  onClick,
  tone,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  tone?: "danger" | "neutral" | "muted";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex min-h-9 min-w-10 items-center justify-center rounded-md px-2.5 py-1 text-13 font-medium ring-1 transition-colors",
        active
          ? tone === "danger"
            ? "bg-[rgba(239,68,68,0.16)] text-danger-ink ring-[rgba(239,68,68,0.34)]"
            : tone === "muted"
            ? "bg-muted text-muted-foreground ring-border"
            : "bg-[rgba(21,190,83,0.16)] text-success-ink ring-[rgba(21,190,83,0.34)]"
          : "bg-background text-muted-foreground ring-border hover:bg-muted",
      )}
    >
      {label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export interface BiologicoFormProps {
  aziendaId: string;
  initialSettore?: Settore;
  initialRisposte?: Record<string, Risposta>;
  initialProtocollo?: string;
  /** Saved agenti/DPI per settore, already read: see `loadBiologico`. */
  saved?: Partial<Record<Settore, BiologicoSaved>>;
  onStateChange?: (state: BiologicoState) => void;
  /** Null while the score cannot be saved (see `biologicoReady`). */
  onResultChange?: (result: BiologicoResult | null) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function BiologicoForm({
  aziendaId,
  initialSettore = "alimentare",
  initialRisposte,
  initialProtocollo = "",
  saved,
  onStateChange,
  onResultChange,
  onDirtyChange,
}: BiologicoFormProps) {
  const storageKey = `biologico-draft-${aziendaId}`;

  const [settore, setSettore] = useState<Settore>(initialSettore);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by "Riprova" to ask for the checklist again.
  const [attempt, setAttempt] = useState(0);
  const [risposteBySettore, setRisposteBySettore] = useState<
    Record<Settore, Record<string, Risposta>>
  >({
    alimentare: {},
    asilo: {},
    dentisti: {},
  });
  const [protocollo, setProtocollo] = useState<string>(initialProtocollo);
  const [hydrated, setHydrated] = useState(false);
  // Agenti (with sintomi/cura) and DPI per settore, segnalazione 2026-10-02.
  // A settore with no entry yet gets seeded from the saved valutazione or,
  // failing that, from the sector defaults the checklist endpoint returns.
  const [defaultsBySettore, setDefaultsBySettore] = useState<
    Partial<Record<Settore, SectorDefaults>>
  >({});
  const [agentiBySettore, setAgentiBySettore] = useState<
    Partial<Record<Settore, AgenteBiologico[]>>
  >({});
  const [dpiBySettore, setDpiBySettore] = useState<
    Partial<Record<Settore, string[]>>
  >({});
  const [touchedExtras, setTouchedExtras] = useState(false);

  // ------------------------------------------------------------------ Draft
  // Hydrate draft from localStorage on mount.
  useEffect(() => {
    try {
      const raw =
        typeof window !== "undefined"
          ? window.localStorage.getItem(storageKey)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw) as {
          settore?: Settore;
          risposteBySettore?: Record<Settore, Record<string, Risposta>>;
          protocollo?: string;
          agentiBySettore?: Partial<Record<Settore, AgenteBiologico[]>>;
          dpiBySettore?: Partial<Record<Settore, string[]>>;
        };
        if (parsed.agentiBySettore) setAgentiBySettore(parsed.agentiBySettore);
        if (parsed.dpiBySettore) setDpiBySettore(parsed.dpiBySettore);
        if (parsed.settore) setSettore(parsed.settore);
        if (parsed.risposteBySettore) {
          setRisposteBySettore((prev) => ({
            ...prev,
            ...parsed.risposteBySettore,
          }));
        }
        if (typeof parsed.protocollo === "string") setProtocollo(parsed.protocollo);
      } else if (initialRisposte) {
        setRisposteBySettore((prev) => ({
          ...prev,
          [initialSettore]: { ...initialRisposte },
        }));
      }
    } catch {
      /* ignore parse errors */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist on any change.
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          settore,
          risposteBySettore,
          protocollo,
          agentiBySettore,
          dpiBySettore,
        }),
      );
    } catch {
      /* ignore quota */
    }
  }, [
    hydrated,
    settore,
    risposteBySettore,
    protocollo,
    agentiBySettore,
    dpiBySettore,
    storageKey,
  ]);

  // ------------------------------------------------------------------ Load
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetchChecklist(settore)
      .then(({ items, defaults }) => {
        if (cancelled) return;
        setItems(items);
        setDefaultsBySettore((prev) => ({ ...prev, [settore]: defaults }));
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Errore di caricamento",
          );
          setItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settore, attempt]);

  // Seed agenti/DPI for the settore once its defaults and the saved
  // valutazioni are known; a draft entry, once present, is never replaced.
  useEffect(() => {
    if (!hydrated) return;
    const defaults = defaultsBySettore[settore];
    if (!defaults) return;
    const fromServer = saved?.[settore];
    const t = setTimeout(() => {
      setAgentiBySettore((prev) =>
        prev[settore]
          ? prev
          : {
              ...prev,
              [settore]: fromServer?.agenti?.length
                ? completeAgenti(fromServer.agenti, defaults.agenti)
                : defaults.agenti,
            },
      );
      setDpiBySettore((prev) =>
        prev[settore]
          ? prev
          : {
              ...prev,
              [settore]: fromServer?.dpi?.length ? fromServer.dpi : defaults.dpi,
            },
      );
    }, 0);
    return () => clearTimeout(t);
  }, [hydrated, saved, settore, defaultsBySettore]);

  const agenti = useMemo(
    () => agentiBySettore[settore] ?? [],
    [agentiBySettore, settore],
  );
  const dpi = useMemo(() => dpiBySettore[settore] ?? [], [dpiBySettore, settore]);

  const setAgenti = useCallback(
    (next: AgenteBiologico[]) => {
      setTouchedExtras(true);
      setAgentiBySettore((prev) => ({ ...prev, [settore]: next }));
    },
    [settore],
  );
  const setDpi = useCallback(
    (next: string[]) => {
      setTouchedExtras(true);
      setDpiBySettore((prev) => ({ ...prev, [settore]: next }));
    },
    [settore],
  );

  // ------------------------------------------------------------------ Scoring
  const risposte = useMemo(
    () => risposteBySettore[settore] ?? {},
    [risposteBySettore, settore],
  );
  const result = useMemo(
    () => computeBiologico(items, risposte),
    [items, risposte],
  );

  const ready = biologicoReady({
    loading,
    failed: loadError !== null,
    itemCount: items.length,
    agenti: agentiBySettore[settore],
    dpi: dpiBySettore[settore],
  });
  useEffect(() => {
    onResultChange?.(ready ? result : null);
  }, [ready, result, onResultChange]);

  useEffect(() => {
    onStateChange?.({
      settore,
      risposte,
      protocolloSanitario: protocollo,
      agenti,
      dpi,
    });
  }, [settore, risposte, protocollo, agenti, dpi, onStateChange]);

  // Dirty tracking — anything entered for this sector counts as dirty.
  useEffect(() => {
    if (!hydrated) return;
    const hasAnswers = Object.keys(risposte).length > 0;
    const hasProtocollo = protocollo.trim().length > 0;
    onDirtyChange?.(hasAnswers || hasProtocollo || touchedExtras);
  }, [hydrated, risposte, protocollo, touchedExtras, onDirtyChange]);

  // ------------------------------------------------------------------ Callbacks
  const setAnswer = useCallback(
    (itemId: string, value: Risposta) => {
      setRisposteBySettore((prev) => {
        const current = prev[settore] ?? {};
        // Clicking the active answer again clears it (toggle off).
        const next = { ...current };
        if (next[itemId] === value) {
          delete next[itemId];
        } else {
          next[itemId] = value;
        }
        return { ...prev, [settore]: next };
      });
    },
    [settore],
  );

  const resetDraft = useCallback(() => {
    setRisposteBySettore((prev) => ({ ...prev, [settore]: {} }));
  }, [settore]);

  // ------------------------------------------------------------------ Render
  const answeredCount = items.length - result.unanswered.length;
  const progressPct =
    items.length > 0 ? Math.round((answeredCount / items.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Sector selector */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Settore di riferimento</CardTitle>
          <CardDescription className="text-13">
            Il settore determina la checklist tecnica e gli agenti biologici
            pre-popolati nel documento.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="settore">Settore</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(SETTORE_META) as Settore[]).map((key) => {
                const active = key === settore;
                const meta = SETTORE_META[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSettore(key)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition-colors",
                      active
                        ? "border-primary bg-primary/5 ring-1 ring-primary/40"
                        : "border-border hover:bg-muted",
                    )}
                    aria-pressed={active}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{meta.label}</span>
                      {active && <Badge variant="secondary">Attivo</Badge>}
                    </div>
                    <p className="mt-1 text-13 text-muted-foreground">
                      {meta.normativa}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Risk summary */}
      <Card className="sticky top-4 z-10 shadow-sm">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Classificazione rischio</CardTitle>
              <CardDescription className="text-13">
                Calcolo live: somma pesata delle risposte NO / peso massimo
                applicabile (criticità alta=3, media=2, bassa=1)
              </CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">
                  {result.noWeight}/{result.maxWeight || 0}
                </div>
                <div className="text-13 text-muted-foreground">
                  Rapporto {(result.ratio * 100).toFixed(0)}%
                </div>
              </div>
              <LivelloBadge
                livello={result.livello}
                className="px-3 py-1 text-sm"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[180px]">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full transition-all duration-500",
                    result.livello === "BASSO" && "bg-risk-green",
                    result.livello === "MEDIO" && "bg-risk-yellow",
                    result.livello === "ALTO" && "bg-risk-red",
                  )}
                  style={{
                    width: `${Math.min(100, result.ratio * 100)}%`,
                  }}
                />
              </div>
              <div className="mt-1 flex justify-between text-13 text-muted-foreground">
                <span>Basso</span>
                <span>15%</span>
                <span>40%</span>
                <span>Alto</span>
              </div>
            </div>
            <Badge variant="secondary" className="gap-1 text-13">
              <span className="tabular-nums">
                {answeredCount}/{items.length || 0}
              </span>
              risposte ({progressPct}%)
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Checklist card */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-sm">
                Checklist {SETTORE_META[settore].label}
              </CardTitle>
              <CardDescription className="text-13">
                {items.length} controlli · {SETTORE_META[settore].normativa}
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              onClick={resetDraft}
              disabled={Object.keys(risposte).length === 0}
              className="px-2.5"
            >
              Azzera risposte settore
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-3">
          {loading && (
            <p className="text-sm text-muted-foreground">Caricamento…</p>
          )}
          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[rgba(199,42,58,0.28)] bg-[rgba(199,42,58,0.05)] px-4 py-3 text-sm text-danger"
            >
              <span>
                <strong className="font-medium">Errore:</strong> {loadError}
              </span>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Riprova
              </Button>
            </div>
          )}
          {!loading && !loadError && items.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nessun controllo disponibile per il settore selezionato.
            </p>
          )}
          {!loading && items.length > 0 && (
            <ul className="divide-y">
              {items.map((item) => {
                const current = risposte[item.id];
                return (
                  <li
                    key={item.id}
                    data-id={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="text-13 tabular-nums"
                        >
                          {item.id}
                        </Badge>
                        <CriticitaBadge criticita={item.criticita} />
                        <span className="text-sm">{item.descrizione}</span>
                      </div>
                    </div>
                    <div
                      className="flex shrink-0 items-center gap-1.5"
                      role="radiogroup"
                      aria-label={`Risposta per ${item.id}`}
                    >
                      <AnswerButton
                        label="SI"
                        active={current === "SI"}
                        onClick={() => setAnswer(item.id, "SI")}
                        tone="neutral"
                      />
                      <AnswerButton
                        label="NO"
                        active={current === "NO"}
                        onClick={() => setAnswer(item.id, "NO")}
                        tone="danger"
                      />
                      <AnswerButton
                        label="N/A"
                        active={current === "NA"}
                        onClick={() => setAnswer(item.id, "NA")}
                        tone="muted"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <MalattieContraibiliCard
        agenti={agenti}
        onChange={setAgenti}
        onRestore={() => setAgenti(defaultsBySettore[settore]?.agenti ?? [])}
      />

      <DpiUtilizzatiCard
        dpi={dpi}
        onChange={setDpi}
        onRestore={() => setDpi(defaultsBySettore[settore]?.dpi ?? [])}
      />

      {/* Protocollo sanitario */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Protocollo sanitario aziendale</CardTitle>
          <CardDescription className="text-13">
            Descrivi visite mediche, esami periodici, vaccinazioni e gestione
            delle esposizioni accidentali. Appare nella sezione Sorveglianza
            sanitaria del documento generato.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <textarea
            id="protocollo"
            value={protocollo}
            onChange={(e) => setProtocollo(e.target.value)}
            rows={5}
            placeholder="Es. Sorveglianza annuale per personale esposto, verifica vaccinazioni HBV per il personale clinico, protocollo post-esposizione attivabile entro 1 ora…"
            className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          />
        </CardContent>
      </Card>
    </div>
  );
}
