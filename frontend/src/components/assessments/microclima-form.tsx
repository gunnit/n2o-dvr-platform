"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Callout } from "@/components/ui/callout";
import { cn } from "@/lib/utils";

/**
 * Threshold (in minutes) below which PHS exposure triggers the mandatory-
 * measures banner per US-3.14. The backend classifies `d_lim < 60` as
 * CRITICO, but the acceptance criterion is stricter: at `d_lim < 30` the
 * shift is physiologically unsustainable and a red banner must be surfaced
 * above the result so the operator cannot overlook it.
 */
const PHS_CRITICAL_DLIM_MIN = 30;

/**
 * Frostbite-risk classes (ISO 11079 Annex D wind chill bands) that force the
 * mandatory-measures banner on the cold-stress form regardless of the
 * general-cooling balance: exposed skin can freeze within minutes.
 */
const IREQ_CRITICAL_FROSTBITE = ["ALTO", "ESTREMO"];

// ---------------------------------------------------------------------------
// Types — mirrors backend PmvPpdRequest/PmvPpdResponse.
// ---------------------------------------------------------------------------

export interface PmvInputs {
  air_temp: number;
  mean_radiant_temp: number;
  air_velocity: number;
  humidity: number;
  metabolic_rate: number;
  clothing_insulation: number;
}

export interface PmvResult {
  // Numeric fields are nullable: the backend returns `null` (livello/category
  // "FUORI_SOGLIA") when inputs fall outside the ISO 7730 applicability limits.
  pmv: number | null;
  ppd: number | null;
  sensation: string;
  category: string; // "A" | "B" | "C" | "FUORI_SOGLIA"
  compliant: boolean;
}

// ---------------------------------------------------------------------------
// Presets — plausible office/industrial scenarios.
// ---------------------------------------------------------------------------

interface Preset {
  id: string;
  label: string;
  hint: string;
  inputs: PmvInputs;
}

const PRESETS: Preset[] = [
  {
    id: "ufficio-inverno",
    label: "Ufficio inverno",
    hint: "20 °C, 50 % RH, attività sedentaria, abbigliamento pesante.",
    inputs: {
      air_temp: 20,
      mean_radiant_temp: 20,
      air_velocity: 0.1,
      humidity: 50,
      metabolic_rate: 1.2,
      clothing_insulation: 1.0,
    },
  },
  {
    id: "ufficio-estate",
    label: "Ufficio estate",
    hint: "26 °C, 55 % RH, attività sedentaria, abbigliamento leggero.",
    inputs: {
      air_temp: 26,
      mean_radiant_temp: 26,
      air_velocity: 0.15,
      humidity: 55,
      metabolic_rate: 1.2,
      clothing_insulation: 0.5,
    },
  },
  {
    id: "industria-leggera",
    label: "Industria leggera",
    hint: "22 °C, attività moderata, tuta da lavoro.",
    inputs: {
      air_temp: 22,
      mean_radiant_temp: 22,
      air_velocity: 0.2,
      humidity: 50,
      metabolic_rate: 1.6,
      clothing_insulation: 0.8,
    },
  },
];

export const DEFAULT_PMV_INPUTS: PmvInputs = PRESETS[0].inputs;

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

/**
 * Format a numeric metric for display. The PMV/PHS endpoints legitimately
 * return `null` for inputs outside the ISO 7730 / 7933 applicability limits
 * (livello "FUORI_SOGLIA"). Rendering must degrade to an em-dash rather than
 * calling `.toFixed()` on a null and crashing the page.
 */
function fmtNum(
  value: number | null | undefined,
  digits: number,
  suffix = "",
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(digits) + suffix;
}

function CategoryBadge({
  category,
  compliant,
}: {
  category: string;
  compliant: boolean;
}) {
  if (category === "FUORI_SOGLIA") {
    return (
      <span className="inline-flex items-center rounded-md bg-[rgba(239,68,68,0.16)] px-2.5 py-1 text-xs font-medium text-[#b01e2e] ring-1 ring-[rgba(239,68,68,0.34)]">
        Fuori soglia
      </span>
    );
  }
  const tone = compliant
    ? category === "A"
      ? "bg-[rgba(21,190,83,0.16)] text-[#0c6b2f] ring-[rgba(21,190,83,0.34)]"
      : category === "B"
      ? "bg-[rgba(21,190,83,0.16)] text-[#0c6b2f] ring-[rgba(21,190,83,0.34)]"
      : "bg-[rgba(245,158,11,0.18)] text-[#8a5c23] ring-[rgba(245,158,11,0.36)]"
    : "bg-[rgba(239,68,68,0.16)] text-[#b01e2e] ring-[rgba(239,68,68,0.34)]";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium ring-1",
        tone,
      )}
    >
      Categoria {category}
    </span>
  );
}

function NumericField({
  label,
  unit,
  value,
  onChange,
  min,
  max,
  step,
  hint,
}: {
  label: string;
  unit: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label className="text-xs">
          {label}
          <span className="ml-1 font-normal text-muted-foreground">({unit})</span>
        </Label>
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {value.toFixed(unit === "clo" || unit === "met" || unit === "m/s" ? 2 : 1)}
        </span>
      </div>
      <Input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") return;
          const n = Number(raw);
          if (!isNaN(n)) onChange(n);
        }}
      />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export interface MicroclimaFormProps {
  aziendaId: string;
  onResultChange?: (result: PmvResult | null) => void;
  onSaved?: () => void;
}

export function MicroclimaPmvForm({
  aziendaId,
  onResultChange,
  onSaved,
}: MicroclimaFormProps) {
  const storageKey = `microclima-pmv-draft-${aziendaId}`;

  const [inputs, setInputs] = useState<PmvInputs>(DEFAULT_PMV_INPUTS);
  const [result, setResult] = useState<PmvResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nomeArea, setNomeArea] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const handleSave = useCallback(async () => {
    if (!result) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      let token: string | null = null;
      try {
        const s = await fetch("/api/auth/session");
        const session = await s.json();
        token = session?.accessToken ?? null;
      } catch {
        /* noop */
      }
      const body = JSON.stringify({
        nome_area: nomeArea || null,
        tipo_ambiente: "moderato",
        temperatura_aria: inputs.air_temp,
        temperatura_radiante: inputs.mean_radiant_temp,
        velocita_aria: inputs.air_velocity,
        umidita_relativa: inputs.humidity,
        metabolismo: inputs.metabolic_rate,
        isolamento_vestiario: inputs.clothing_insulation,
        pmv: result.pmv,
        ppd: result.ppd,
        categoria_comfort: result.category,
        livello_rischio: result.compliant ? "BASSO" : "MEDIO",
      });
      const res = await fetch(
        `${apiUrl}/api/v1/aziende/${aziendaId}/microclima-valutazioni`,
        {
          method: "POST",
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              }
            : { "Content-Type": "application/json" },
          body,
        },
      );
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`API ${res.status}: ${txt}`);
      }
      setSaveMessage(
        `Salvata: ${nomeArea || "(area senza nome)"} — PMV ${fmtNum(result.pmv, 2)}, PPD ${fmtNum(result.ppd, 1, "%")}.`,
      );
      onSaved?.();
    } catch (err) {
      setSaveMessage(
        err instanceof Error ? `Errore: ${err.message}` : "Errore sconosciuto",
      );
    } finally {
      setSaving(false);
    }
  }, [aziendaId, inputs, nomeArea, onSaved, result]);

  // Hydrate from localStorage
  useEffect(() => {
    try {
      const raw =
        typeof window !== "undefined"
          ? window.localStorage.getItem(storageKey)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PmvInputs>;
        setInputs({ ...DEFAULT_PMV_INPUTS, ...parsed });
      } else {
        setInputs(DEFAULT_PMV_INPUTS);
      }
    } catch {
      setInputs(DEFAULT_PMV_INPUTS);
    }
  }, [storageKey]);

  // Persist on change
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(inputs));
    } catch {
      // ignore
    }
  }, [inputs, storageKey]);

  // Debounced live compute via the backend — the formula is iterative.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      (async () => {
        setLoading(true);
        setError(null);
        try {
          const apiUrl =
            process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
          let token: string | null = null;
          try {
            const s = await fetch("/api/auth/session");
            const session = await s.json();
            token = session?.accessToken ?? null;
          } catch {
            /* noop */
          }
          const res = await fetch(`${apiUrl}/api/v1/calculate/microclima/pmv`, {
            method: "POST",
            headers: token
              ? {
                  Authorization: `Bearer ${token}`,
                  "Content-Type": "application/json",
                }
              : { "Content-Type": "application/json" },
            body: JSON.stringify(inputs),
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`API error ${res.status}`);
          const data = (await res.json()) as PmvResult;
          setResult(data);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setError(
            err instanceof Error ? err.message : "Errore di calcolo",
          );
          setResult(null);
        } finally {
          setLoading(false);
        }
      })();
      return () => controller.abort();
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [inputs]);

  useEffect(() => {
    onResultChange?.(result);
  }, [result, onResultChange]);

  const setField = useCallback(<K extends keyof PmvInputs>(key: K, value: PmvInputs[K]) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  }, []);

  const applyPreset = useCallback((preset: Preset) => {
    setInputs(preset.inputs);
  }, []);

  const resetDraft = useCallback(() => {
    setInputs(DEFAULT_PMV_INPUTS);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, [storageKey]);

  // PMV bar position (−3..+3 → 0..100 %)
  const pmvPct = useMemo(() => {
    if (!result || result.pmv === null) return 50;
    const clamped = Math.max(-3, Math.min(3, result.pmv));
    return ((clamped + 3) / 6) * 100;
  }, [result]);

  return (
    <div className="space-y-6">
      {/* Sticky live result */}
      <Card className="sticky top-4 z-10 shadow-sm">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Comfort termico (PMV/PPD)</CardTitle>
              <CardDescription className="text-xs">
                ISO 7730:2006 · scala −3 (molto freddo) … +3 (molto caldo)
              </CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">
                  {result ? fmtNum(result.pmv, 2) : "—"}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  PMV
                </div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">
                  {result ? fmtNum(result.ppd, 1, "%") : "—"}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  PPD
                </div>
              </div>
              {result ? (
                <CategoryBadge
                  category={result.category}
                  compliant={result.compliant}
                />
              ) : (
                <Badge variant="secondary" className="text-xs">
                  {loading ? "…" : "—"}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          {/* PMV scale bar: gradient from blue (cold) to red (hot), marker at PMV */}
          <div className="space-y-1">
            <div className="relative h-3 overflow-hidden rounded-full bg-gradient-to-r from-blue-500 via-emerald-500 to-rose-500">
              <div
                className="absolute top-0 h-3 w-0.5 bg-foreground shadow"
                style={{ left: `calc(${pmvPct}% - 1px)` }}
              />
            </div>
            <div className="flex justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
              <span>−3 freddo</span>
              <span>−1</span>
              <span>0 neutro</span>
              <span>+1</span>
              <span>+3 caldo</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline" className="tabular-nums">
              Sensazione: {result ? result.sensation : "—"}
            </Badge>
            <Badge
              variant="outline"
              className={cn(
                "tabular-nums",
                result?.compliant
                  ? "border-[rgba(16,140,61,0.4)] text-[#0c6b2f]"
                  : "border-[rgba(199,42,58,0.4)] text-[#b01e2e]",
              )}
            >
              {result
                ? result.compliant
                  ? "Conforme ISO 7730"
                  : "Non conforme"
                : "—"}
            </Badge>
            {error && (
              // Inline rather than a FormError box: this sits next to the
              // result Badge in a status row, not under a submit button. It
              // still needs announcing — the calculation silently not having
              // happened is exactly what an operator must not miss.
              <span role="alert" className="text-[11px] text-destructive">
                {error}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Presets */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Scenari predefiniti</CardTitle>
          <CardDescription className="text-xs">
            Applica valori plausibili per una tipologia di ambiente, poi modifica.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 pt-4">
          {PRESETS.map((p) => (
            <Button
              key={p.id}
              variant="outline"
              size="sm"
              onClick={() => applyPreset(p)}
              title={p.hint}
            >
              {p.label}
            </Button>
          ))}
        </CardContent>
      </Card>

      {/* Inputs */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Parametri microclimatici</CardTitle>
          <CardDescription className="text-xs">
            Sei parametri per il calcolo PMV/PPD. Il calcolo server-side è
            iterativo (ISO 7730) e si aggiorna automaticamente.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-x-6 gap-y-4 pt-4 md:grid-cols-2">
          <NumericField
            label="Temperatura aria (Ta)"
            unit="°C"
            value={inputs.air_temp}
            onChange={(v) => setField("air_temp", v)}
            min={10}
            max={40}
            step={0.1}
            hint="Limiti applicabilità ISO 7730: 10–30 °C."
          />
          <NumericField
            label="Temperatura radiante media (Tr)"
            unit="°C"
            value={inputs.mean_radiant_temp}
            onChange={(v) => setField("mean_radiant_temp", v)}
            min={10}
            max={40}
            step={0.1}
            hint="Limiti ISO 7730: 10–40 °C. Spesso ≈ Ta in ambienti senza superfici calde/fredde."
          />
          <NumericField
            label="Velocità aria (Va)"
            unit="m/s"
            value={inputs.air_velocity}
            onChange={(v) => setField("air_velocity", v)}
            min={0}
            max={2}
            step={0.05}
            hint="Tipicamente 0.1–0.2 m/s in ambienti chiusi."
          />
          <NumericField
            label="Umidità relativa (Ur)"
            unit="%"
            value={inputs.humidity}
            onChange={(v) => setField("humidity", v)}
            min={0}
            max={100}
            step={1}
          />
          <NumericField
            label="Tasso metabolico (M)"
            unit="met"
            value={inputs.metabolic_rate}
            onChange={(v) => setField("metabolic_rate", v)}
            min={0.7}
            max={4.0}
            step={0.1}
            hint="1.0 riposo · 1.2 ufficio · 1.6 attività moderata · 2.0+ lavoro pesante."
          />
          <NumericField
            label="Isolamento abbigliamento (Icl)"
            unit="clo"
            value={inputs.clothing_insulation}
            onChange={(v) => setField("clothing_insulation", v)}
            min={0}
            max={2.0}
            step={0.05}
            hint="0.5 estivo · 1.0 invernale tipico · 1.5 molto caldo."
          />
        </CardContent>
      </Card>

      {/* Save to dossier */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="space-y-3 py-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
            <div>
              <Label htmlFor="pmv-nome-area" className="text-xs">
                Nome / identificativo area
              </Label>
              <Input
                id="pmv-nome-area"
                placeholder="Es. Ufficio open-space"
                value={nomeArea}
                onChange={(e) => setNomeArea(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button
                disabled={!result || result.pmv === null || saving}
                onClick={handleSave}
              >
                {saving ? "Salvataggio…" : "Salva nel fascicolo"}
              </Button>
            </div>
          </div>
          {saveMessage && (
            <p
              className={cn(
                "text-xs",
                saveMessage.startsWith("Errore")
                  ? "text-destructive"
                  : "text-[#0c6b2f]",
              )}
            >
              {saveMessage}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div className="text-xs text-muted-foreground">
          Bozza salvata automaticamente
        </div>
        <button
          type="button"
          onClick={resetDraft}
          className="-my-1 py-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Ripristina valori predefiniti
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PHS form (ISO 7933) — severe heat only.
// ---------------------------------------------------------------------------


export interface PhsInputs {
  air_temp: number;
  mean_radiant_temp: number;
  air_velocity: number;
  humidity: number;
  metabolic_rate: number;
  clothing_insulation: number;
  posture: "sitting" | "standing" | "crouching";
  acclimatized: boolean;
  drink_free: boolean;
  duration_min: number;
}

export interface PhsResult {
  // Numeric fields are nullable: the backend returns `null` (livello
  // "FUORI_SOGLIA") when inputs fall outside the ISO 7933 applicability limits
  // — e.g. severe heat combined with very high relative humidity.
  t_re: number | null;
  t_sk: number | null;
  d_lim_t_re: number | null;
  d_lim_loss_50: number | null;
  d_lim_loss_95: number | null;
  sweat_loss_g: number | null;
  d_lim: number | null;
  livello: string;
}

export const DEFAULT_PHS_INPUTS: PhsInputs = {
  air_temp: 35,
  mean_radiant_temp: 35,
  air_velocity: 0.3,
  humidity: 50,
  metabolic_rate: 2.5,
  clothing_insulation: 0.5,
  posture: "standing",
  acclimatized: true,
  drink_free: true,
  duration_min: 480,
};

function LivelloBadge({ livello }: { livello: string }) {
  const tone =
    livello === "ACCETTABILE"
      ? "bg-[rgba(21,190,83,0.16)] text-[#0c6b2f] ring-[rgba(21,190,83,0.34)]"
      : livello === "LIMITE"
      ? "bg-[rgba(245,158,11,0.18)] text-[#8a5c23] ring-[rgba(245,158,11,0.36)]"
      : "bg-[rgba(239,68,68,0.16)] text-[#b01e2e] ring-[rgba(239,68,68,0.34)]";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium ring-1",
        tone,
      )}
    >
      {livello}
    </span>
  );
}

function ChoiceButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-md px-2.5 py-1 text-xs font-medium ring-1 transition-colors",
        active
          ? "bg-primary/10 text-primary ring-primary/40"
          : "bg-background text-muted-foreground ring-border hover:bg-muted",
      )}
    >
      {label}
    </button>
  );
}

export interface MicroclimaPhsFormProps {
  aziendaId: string;
  onResultChange?: (result: PhsResult | null) => void;
  onSaved?: () => void;
}

export function MicroclimaPhsForm({
  aziendaId,
  onResultChange,
  onSaved,
}: MicroclimaPhsFormProps) {
  const storageKey = `microclima-phs-draft-${aziendaId}`;

  const [inputs, setInputs] = useState<PhsInputs>(DEFAULT_PHS_INPUTS);
  const [result, setResult] = useState<PhsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nomeArea, setNomeArea] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const handleSavePhs = useCallback(async () => {
    if (!result) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      let token: string | null = null;
      try {
        const s = await fetch("/api/auth/session");
        const session = await s.json();
        token = session?.accessToken ?? null;
      } catch {
        /* noop */
      }
      const body = JSON.stringify({
        nome_area: nomeArea || null,
        tipo_ambiente: "severo_caldo",
        temperatura_aria: inputs.air_temp,
        temperatura_radiante: inputs.mean_radiant_temp,
        velocita_aria: inputs.air_velocity,
        umidita_relativa: inputs.humidity,
        metabolismo: inputs.metabolic_rate,
        isolamento_vestiario: inputs.clothing_insulation,
        phs_sw_tot: result.sweat_loss_g ?? null,
        phs_t_re: result.t_re ?? null,
        dlim_loss50: result.d_lim_loss_50 ?? null,
        livello_rischio: result.livello ?? null,
      });
      const res = await fetch(
        `${apiUrl}/api/v1/aziende/${aziendaId}/microclima-valutazioni`,
        {
          method: "POST",
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              }
            : { "Content-Type": "application/json" },
          body,
        },
      );
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`API ${res.status}: ${txt}`);
      }
      setSaveMessage(
        `Salvata: ${nomeArea || "(area senza nome)"} — d_lim ${fmtNum(result.d_lim, 0)} min.`,
      );
      onSaved?.();
    } catch (err) {
      setSaveMessage(
        err instanceof Error ? `Errore: ${err.message}` : "Errore sconosciuto",
      );
    } finally {
      setSaving(false);
    }
  }, [aziendaId, inputs, nomeArea, onSaved, result]);

  useEffect(() => {
    try {
      const raw =
        typeof window !== "undefined"
          ? window.localStorage.getItem(storageKey)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PhsInputs>;
        setInputs({ ...DEFAULT_PHS_INPUTS, ...parsed });
      } else {
        setInputs(DEFAULT_PHS_INPUTS);
      }
    } catch {
      setInputs(DEFAULT_PHS_INPUTS);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(inputs));
    } catch {
      // ignore
    }
  }, [inputs, storageKey]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      (async () => {
        setLoading(true);
        setError(null);
        try {
          const apiUrl =
            process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
          let token: string | null = null;
          try {
            const s = await fetch("/api/auth/session");
            const session = await s.json();
            token = session?.accessToken ?? null;
          } catch {
            /* noop */
          }
          const res = await fetch(`${apiUrl}/api/v1/calculate/microclima/phs`, {
            method: "POST",
            headers: token
              ? {
                  Authorization: `Bearer ${token}`,
                  "Content-Type": "application/json",
                }
              : { "Content-Type": "application/json" },
            body: JSON.stringify(inputs),
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`API error ${res.status}`);
          const data = (await res.json()) as PhsResult;
          setResult(data);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setError(err instanceof Error ? err.message : "Errore di calcolo");
          setResult(null);
        } finally {
          setLoading(false);
        }
      })();
      return () => controller.abort();
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [inputs]);

  useEffect(() => {
    onResultChange?.(result);
  }, [result, onResultChange]);

  const setField = useCallback(<K extends keyof PhsInputs>(key: K, value: PhsInputs[K]) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  }, []);

  const resetDraft = useCallback(() => {
    setInputs(DEFAULT_PHS_INPUTS);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, [storageKey]);

  return (
    <div className="space-y-6">
      {/* Scope note */}
      <Callout tone="info">
        <p className="font-semibold">Ambito di applicazione</p>
        <p className="mt-0.5">
          Applicabile solo per esposizioni a caldo severo (es. fonderie,
          cantieri estivi con temperature &gt;30 °C, panetterie industriali,
          vetrerie). Per ambienti di comfort normale usare la scheda PMV/PPD.
        </p>
      </Callout>

      {/* Critical-exposure banner (US-3.14 AC3): Dlim < 30 min.
          Guard against null d_lim — the API returns null for inputs outside
          the ISO 7933 applicability limits, and `null < 30` is truthy in JS. */}
      {result && result.d_lim !== null && result.d_lim < PHS_CRITICAL_DLIM_MIN && (
        <Callout role="alert" tone="danger">
          <p className="font-semibold">Esposizione critica – misure obbligatorie</p>
          <p className="mt-0.5">
            Dlim = {fmtNum(result.d_lim, 0)}&prime; (&lt; {PHS_CRITICAL_DLIM_MIN}&prime;).
            Interrompere l&apos;esposizione, predisporre rotazione/cicli di
            recupero in area climatizzata e attivare la sorveglianza sanitaria
            rinforzata ai sensi dell&apos;art. 181 D.Lgs. 81/2008.
          </p>
        </Callout>
      )}

      {/* Live result */}
      <Card className="sticky top-4 z-10 shadow-sm">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Stress termico (PHS)</CardTitle>
              <CardDescription className="text-xs">
                ISO 7933:2023 · Dlim = tempo massimo di esposizione
              </CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">
                  {result ? fmtNum(result.d_lim, 0, "′") : "—"}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Dlim
                </div>
              </div>
              {result ? (
                <LivelloBadge livello={result.livello} />
              ) : (
                <Badge variant="secondary" className="text-xs">
                  {loading ? "…" : "—"}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 pt-4 text-xs sm:grid-cols-4">
          <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
            <span className="text-muted-foreground">T corporea</span>
            <span className="font-medium tabular-nums">
              {result ? fmtNum(result.t_re, 1, " °C") : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
            <span className="text-muted-foreground">T cute</span>
            <span className="font-medium tabular-nums">
              {result ? fmtNum(result.t_sk, 1, " °C") : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
            <span className="text-muted-foreground">Dlim T_re</span>
            <span className="font-medium tabular-nums">
              {result ? fmtNum(result.d_lim_t_re, 0, "′") : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
            <span className="text-muted-foreground">Sudore</span>
            <span className="font-medium tabular-nums">
              {result ? fmtNum(result.sweat_loss_g, 0, " g") : "—"}
            </span>
          </div>
        </CardContent>
        {error && (
          <div className="border-t px-6 py-2 text-[11px] text-destructive">
            {error}
          </div>
        )}
      </Card>

      {/* Inputs */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Parametri ambientali</CardTitle>
          <CardDescription className="text-xs">
            Range ISO 7933: Ta 15–50 °C, Tr 15–60 °C, Va 0–3 m/s, M 1.0–7.5 met,
            Icl 0.1–1.0 clo.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-x-6 gap-y-4 pt-4 md:grid-cols-2">
          <NumericField
            label="Temperatura aria (Ta)"
            unit="°C"
            value={inputs.air_temp}
            onChange={(v) => setField("air_temp", v)}
            min={15}
            max={50}
            step={0.5}
          />
          <NumericField
            label="Temperatura radiante (Tr)"
            unit="°C"
            value={inputs.mean_radiant_temp}
            onChange={(v) => setField("mean_radiant_temp", v)}
            min={15}
            max={60}
            step={0.5}
          />
          <NumericField
            label="Velocità aria (Va)"
            unit="m/s"
            value={inputs.air_velocity}
            onChange={(v) => setField("air_velocity", v)}
            min={0}
            max={3}
            step={0.05}
          />
          <NumericField
            label="Umidità relativa"
            unit="%"
            value={inputs.humidity}
            onChange={(v) => setField("humidity", v)}
            min={0}
            max={100}
            step={1}
          />
          <NumericField
            label="Tasso metabolico (M)"
            unit="met"
            value={inputs.metabolic_rate}
            onChange={(v) => setField("metabolic_rate", v)}
            min={1.0}
            max={7.5}
            step={0.1}
            hint="Lavoro moderato 2.0 · pesante 3.0 · molto pesante 4.0+."
          />
          <NumericField
            label="Isolamento abbigliamento"
            unit="clo"
            value={inputs.clothing_insulation}
            onChange={(v) => setField("clothing_insulation", v)}
            min={0.1}
            max={1.0}
            step={0.05}
          />
          <NumericField
            label="Durata esposizione"
            unit="min"
            value={inputs.duration_min}
            onChange={(v) => setField("duration_min", Math.round(v))}
            min={1}
            max={480}
            step={30}
            hint="Durata turno o sessione valutata. Max 480 min."
          />
          <div className="space-y-1.5">
            <Label className="text-xs">Postura</Label>
            <div className="flex flex-wrap gap-1.5">
              <ChoiceButton
                label="In piedi"
                active={inputs.posture === "standing"}
                onClick={() => setField("posture", "standing")}
              />
              <ChoiceButton
                label="Seduto"
                active={inputs.posture === "sitting"}
                onClick={() => setField("posture", "sitting")}
              />
              <ChoiceButton
                label="Accovacciato"
                active={inputs.posture === "crouching"}
                onClick={() => setField("posture", "crouching")}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Condizioni del lavoratore</Label>
            <div className="flex flex-wrap gap-1.5">
              <ChoiceButton
                label={inputs.acclimatized ? "Acclimatato" : "Non acclimatato"}
                active={inputs.acclimatized}
                onClick={() => setField("acclimatized", !inputs.acclimatized)}
              />
              <ChoiceButton
                label={
                  inputs.drink_free ? "Accesso libero a bere" : "Accesso limitato"
                }
                active={inputs.drink_free}
                onClick={() => setField("drink_free", !inputs.drink_free)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Save to dossier */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="space-y-3 py-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
            <div>
              <Label htmlFor="phs-nome-area" className="text-xs">
                Nome / identificativo area
              </Label>
              <Input
                id="phs-nome-area"
                placeholder="Es. Reparto fonderia"
                value={nomeArea}
                onChange={(e) => setNomeArea(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button
                disabled={!result || result.d_lim === null || saving}
                onClick={handleSavePhs}
              >
                {saving ? "Salvataggio…" : "Salva nel fascicolo"}
              </Button>
            </div>
          </div>
          {saveMessage && (
            <p
              className={cn(
                "text-xs",
                saveMessage.startsWith("Errore")
                  ? "text-destructive"
                  : "text-[#0c6b2f]",
              )}
            >
              {saveMessage}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div className="text-xs text-muted-foreground">
          Bozza salvata automaticamente
        </div>
        <button
          type="button"
          onClick={resetDraft}
          className="-my-1 py-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Ripristina valori predefiniti
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// IREQ form (ISO 11079) — severe cold only.
// ---------------------------------------------------------------------------

export interface IreqInputs {
  air_temp: number;
  mean_radiant_temp: number;
  air_velocity: number;
  humidity: number;
  metabolic_rate: number;
  clothing_insulation: number;
  duration_min: number;
}

export interface IreqResult {
  t_o: number;
  ireq_neutral: number;
  ireq_minimal: number;
  icl: number;
  delta_clo: number;
  dle_min: number | null;
  t_wc: number | null;
  frostbite_risk: string; // BASSO | MODERATO | ALTO | ESTREMO | NON_APPLICABILE
  livello: string; // ACCETTABILE | LIMITE | CRITICO
}

interface IreqPreset {
  id: string;
  label: string;
  hint: string;
  inputs: IreqInputs;
}

const IREQ_PRESETS: IreqPreset[] = [
  {
    id: "cella-frigorifera",
    label: "Cella frigorifera (+2 °C)",
    hint: "+2 °C, aria quasi ferma, lavoro moderato, giacca termica.",
    inputs: {
      air_temp: 2,
      mean_radiant_temp: 2,
      air_velocity: 0.3,
      humidity: 85,
      metabolic_rate: 2.0,
      clothing_insulation: 1.5,
      duration_min: 480,
    },
  },
  {
    id: "cella-surgelati",
    label: "Cella surgelati (−25 °C)",
    hint: "−25 °C, completo isotermico da cella, movimentazione merci.",
    inputs: {
      air_temp: -25,
      mean_radiant_temp: -25,
      air_velocity: 0.4,
      humidity: 85,
      metabolic_rate: 2.0,
      clothing_insulation: 3.5,
      duration_min: 480,
    },
  },
  {
    id: "esterno-invernale",
    label: "Esterno invernale ventoso",
    hint: "−5 °C con vento 6 m/s, lavoro fisico, abbigliamento invernale.",
    inputs: {
      air_temp: -5,
      mean_radiant_temp: -5,
      air_velocity: 6,
      humidity: 70,
      metabolic_rate: 2.8,
      clothing_insulation: 2.0,
      duration_min: 480,
    },
  },
];

export const DEFAULT_IREQ_INPUTS: IreqInputs = IREQ_PRESETS[0].inputs;

function FrostbiteBadge({ risk }: { risk: string }) {
  if (risk === "NON_APPLICABILE") {
    return (
      <Badge variant="outline" className="tabular-nums">
        Congelamento: non applicabile
      </Badge>
    );
  }
  const tone =
    risk === "BASSO"
      ? "border-[rgba(16,140,61,0.4)] text-[#0c6b2f]"
      : risk === "MODERATO"
      ? "border-[rgba(245,158,11,0.4)] text-[#8a5c23]"
      : "border-[rgba(199,42,58,0.4)] text-[#b01e2e]";
  return (
    <Badge variant="outline" className={cn("tabular-nums", tone)}>
      Congelamento: {risk}
    </Badge>
  );
}

export interface MicroclimaIreqFormProps {
  aziendaId: string;
  onResultChange?: (result: IreqResult | null) => void;
  onSaved?: () => void;
}

export function MicroclimaIreqForm({
  aziendaId,
  onResultChange,
  onSaved,
}: MicroclimaIreqFormProps) {
  const storageKey = `microclima-ireq-draft-${aziendaId}`;

  const [inputs, setInputs] = useState<IreqInputs>(DEFAULT_IREQ_INPUTS);
  const [result, setResult] = useState<IreqResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nomeArea, setNomeArea] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const handleSaveIreq = useCallback(async () => {
    if (!result) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      let token: string | null = null;
      try {
        const s = await fetch("/api/auth/session");
        const session = await s.json();
        token = session?.accessToken ?? null;
      } catch {
        /* noop */
      }
      const body = JSON.stringify({
        nome_area: nomeArea || null,
        tipo_ambiente: "severo_freddo",
        temperatura_aria: inputs.air_temp,
        temperatura_radiante: inputs.mean_radiant_temp,
        velocita_aria: inputs.air_velocity,
        umidita_relativa: inputs.humidity,
        metabolismo: inputs.metabolic_rate,
        isolamento_vestiario: inputs.clothing_insulation,
        ireq_neutral: result.ireq_neutral,
        ireq_minimal: result.ireq_minimal,
        t_wind_chill: result.t_wc ?? null,
        dle_freddo: result.dle_min ?? null,
        livello_rischio: result.livello ?? null,
      });
      const res = await fetch(
        `${apiUrl}/api/v1/aziende/${aziendaId}/microclima-valutazioni`,
        {
          method: "POST",
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              }
            : { "Content-Type": "application/json" },
          body,
        },
      );
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`API ${res.status}: ${txt}`);
      }
      setSaveMessage(
        `Salvata: ${nomeArea || "(area senza nome)"} — IREQ ${fmtNum(result.ireq_neutral, 2)} clo, livello ${result.livello}.`,
      );
      onSaved?.();
    } catch (err) {
      setSaveMessage(
        err instanceof Error ? `Errore: ${err.message}` : "Errore sconosciuto",
      );
    } finally {
      setSaving(false);
    }
  }, [aziendaId, inputs, nomeArea, onSaved, result]);

  // Hydrate from localStorage
  useEffect(() => {
    try {
      const raw =
        typeof window !== "undefined"
          ? window.localStorage.getItem(storageKey)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<IreqInputs>;
        setInputs({ ...DEFAULT_IREQ_INPUTS, ...parsed });
      } else {
        setInputs(DEFAULT_IREQ_INPUTS);
      }
    } catch {
      setInputs(DEFAULT_IREQ_INPUTS);
    }
  }, [storageKey]);

  // Persist on change
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(inputs));
    } catch {
      // ignore
    }
  }, [inputs, storageKey]);

  // Debounced live compute via the backend (same flow as PMV/PHS; the
  // endpoint lives on the microclima router, so it is azienda-scoped).
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const controller = new AbortController();
      (async () => {
        setLoading(true);
        setError(null);
        try {
          const apiUrl =
            process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
          let token: string | null = null;
          try {
            const s = await fetch("/api/auth/session");
            const session = await s.json();
            token = session?.accessToken ?? null;
          } catch {
            /* noop */
          }
          const res = await fetch(
            `${apiUrl}/api/v1/aziende/${aziendaId}/microclima-valutazioni/calc/ireq`,
            {
              method: "POST",
              headers: token
                ? {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                  }
                : { "Content-Type": "application/json" },
              body: JSON.stringify(inputs),
              signal: controller.signal,
            },
          );
          if (!res.ok) throw new Error(`API error ${res.status}`);
          const data = (await res.json()) as IreqResult;
          setResult(data);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setError(err instanceof Error ? err.message : "Errore di calcolo");
          setResult(null);
        } finally {
          setLoading(false);
        }
      })();
      return () => controller.abort();
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [aziendaId, inputs]);

  useEffect(() => {
    onResultChange?.(result);
  }, [result, onResultChange]);

  const setField = useCallback(<K extends keyof IreqInputs>(key: K, value: IreqInputs[K]) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  }, []);

  const applyPreset = useCallback((preset: IreqPreset) => {
    setInputs(preset.inputs);
  }, []);

  const resetDraft = useCallback(() => {
    setInputs(DEFAULT_IREQ_INPUTS);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, [storageKey]);

  const showCriticalBanner =
    result &&
    (result.livello === "CRITICO" ||
      IREQ_CRITICAL_FROSTBITE.includes(result.frostbite_risk));

  return (
    <div className="space-y-6">
      {/* Scope note */}
      <Callout tone="info">
        <p className="font-semibold">Ambito di applicazione</p>
        <p className="mt-0.5">
          Applicabile solo per esposizioni a freddo severo (es. celle
          frigorifere e di surgelazione, magazzini non riscaldati, lavoro
          all&apos;aperto in inverno). Per ambienti di comfort normale usare la
          scheda PMV/PPD.
        </p>
      </Callout>

      {/* Critical-exposure banner: insulation below IREQ minimo, or high
          frostbite risk from the wind chill screening (Annex D). */}
      {showCriticalBanner && (
        <Callout role="alert" tone="danger">
          <p className="font-semibold">
            Esposizione critica – misure obbligatorie
          </p>
          <p className="mt-0.5">
            {result?.dle_min !== null && result?.dle_min !== undefined
              ? `Isolamento insufficiente: limitare l'esposizione a ${fmtNum(result.dle_min, 0)}′ (DLE), `
              : "Rischio di congelamento della cute esposta: "}
            prevedere pause di riscaldamento in locale temperato, indumenti con
            isolamento ≥ {fmtNum(result?.ireq_neutral ?? null, 2)} clo,
            protezione di mani/viso e sorveglianza sanitaria ai sensi
            dell&apos;art. 181 D.Lgs. 81/2008.
          </p>
        </Callout>
      )}

      {/* Live result */}
      <Card className="sticky top-4 z-10 shadow-sm">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Stress da freddo (IREQ)
              </CardTitle>
              <CardDescription className="text-xs">
                ISO 11079:2008 · IREQ = isolamento del vestiario richiesto
              </CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">
                  {result ? fmtNum(result.ireq_neutral, 2) : "—"}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  IREQ neutro (clo)
                </div>
              </div>
              {result ? (
                <LivelloBadge livello={result.livello} />
              ) : (
                <Badge variant="secondary" className="text-xs">
                  {loading ? "…" : "—"}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">IREQ minimo</span>
              <span className="font-medium tabular-nums">
                {result ? fmtNum(result.ireq_minimal, 2, " clo") : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">Icl indossato</span>
              <span className="font-medium tabular-nums">
                {result ? fmtNum(result.icl, 2, " clo") : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">Wind chill</span>
              <span className="font-medium tabular-nums">
                {result ? fmtNum(result.t_wc, 1, " °C") : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">DLE</span>
              <span className="font-medium tabular-nums">
                {result && result.dle_min !== null
                  ? fmtNum(result.dle_min, 0, "′")
                  : "—"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {result && <FrostbiteBadge risk={result.frostbite_risk} />}
            {result && result.delta_clo > 0 && (
              <Badge variant="outline" className="tabular-nums">
                Isolamento aggiuntivo consigliato: +
                {fmtNum(result.delta_clo, 2)} clo
              </Badge>
            )}
            {error && (
              <span role="alert" className="text-[11px] text-destructive">
                {error}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Presets */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Scenari predefiniti</CardTitle>
          <CardDescription className="text-xs">
            Applica valori plausibili per una tipologia di ambiente freddo, poi
            modifica.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 pt-4">
          {IREQ_PRESETS.map((p) => (
            <Button
              key={p.id}
              variant="outline"
              size="sm"
              onClick={() => applyPreset(p)}
              title={p.hint}
            >
              {p.label}
            </Button>
          ))}
        </CardContent>
      </Card>

      {/* Inputs */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Parametri ambientali</CardTitle>
          <CardDescription className="text-xs">
            Range: Ta da −50 a +10 °C, Va 0–20 m/s (vento), M 0.8–5 met, Icl
            0–5 clo. Il calcolo segue la UNI EN ISO 11079 (IREQ + wind chill).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-x-6 gap-y-4 pt-4 md:grid-cols-2">
          <NumericField
            label="Temperatura aria (Ta)"
            unit="°C"
            value={inputs.air_temp}
            onChange={(v) => setField("air_temp", v)}
            min={-50}
            max={10}
            step={0.5}
            hint="Celle surgelati −18/−30 °C · celle frigo 0/+4 °C."
          />
          <NumericField
            label="Temperatura radiante (Tr)"
            unit="°C"
            value={inputs.mean_radiant_temp}
            onChange={(v) => setField("mean_radiant_temp", v)}
            min={-50}
            max={15}
            step={0.5}
            hint="Spesso ≈ Ta in assenza di superfici molto calde/fredde."
          />
          <NumericField
            label="Velocità aria / vento (Va)"
            unit="m/s"
            value={inputs.air_velocity}
            onChange={(v) => setField("air_velocity", v)}
            min={0}
            max={20}
            step={0.1}
            hint="Per lavoro all'aperto inserire la velocità del vento."
          />
          <NumericField
            label="Umidità relativa"
            unit="%"
            value={inputs.humidity}
            onChange={(v) => setField("humidity", v)}
            min={0}
            max={100}
            step={1}
          />
          <NumericField
            label="Tasso metabolico (M)"
            unit="met"
            value={inputs.metabolic_rate}
            onChange={(v) => setField("metabolic_rate", v)}
            min={0.8}
            max={5.0}
            step={0.1}
            hint="Lavoro leggero 1.6 · moderato 2.0 · pesante 3.0+."
          />
          <NumericField
            label="Isolamento abbigliamento (Icl)"
            unit="clo"
            value={inputs.clothing_insulation}
            onChange={(v) => setField("clothing_insulation", v)}
            min={0}
            max={5}
            step={0.05}
            hint="Invernale 1.5–2 clo · completo da cella 2.5–3.5 clo."
          />
          <NumericField
            label="Durata esposizione"
            unit="min"
            value={inputs.duration_min}
            onChange={(v) => setField("duration_min", Math.round(v))}
            min={1}
            max={480}
            step={30}
            hint="Durata turno o sessione valutata. Max 480 min."
          />
        </CardContent>
      </Card>

      {/* Save to dossier */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="space-y-3 py-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
            <div>
              <Label htmlFor="ireq-nome-area" className="text-xs">
                Nome / identificativo area
              </Label>
              <Input
                id="ireq-nome-area"
                placeholder="Es. Cella surgelati -25 °C"
                value={nomeArea}
                onChange={(e) => setNomeArea(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button disabled={!result || saving} onClick={handleSaveIreq}>
                {saving ? "Salvataggio…" : "Salva nel fascicolo"}
              </Button>
            </div>
          </div>
          {saveMessage && (
            <p
              className={cn(
                "text-xs",
                saveMessage.startsWith("Errore")
                  ? "text-destructive"
                  : "text-[#0c6b2f]",
              )}
            >
              {saveMessage}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div className="text-xs text-muted-foreground">
          Bozza salvata automaticamente
        </div>
        <button
          type="button"
          onClick={resetDraft}
          className="-my-1 py-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Ripristina valori predefiniti
        </button>
      </div>
    </div>
  );
}
