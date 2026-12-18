"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  FileCheck,
  FilePlus2,
  FileText,
  MapPin,
  Plus,
  Search,
  Users,
  Zap,
} from "lucide-react";

import type { Azienda } from "@/types";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import { companiesPercent, creditsPercent } from "@/lib/billing";
import { parseApiDate } from "@/lib/ui/api-date";
import { useTenantVocabulary } from "@/hooks/use-tenant-vocabulary";
import {
  SurveillanceAlerts,
  useSurveillanceAlerts,
} from "@/components/dashboard/surveillance-alerts";
import { dashboardStatus } from "@/lib/dashboard-status";
import {
  Meter,
  StatusPill,
  percentOf,
  planDisplayName,
} from "@/components/billing/billing-ui";
import { useEntitlementsContext } from "@/components/billing/entitlements-provider";
import { usePermissions } from "@/hooks/use-permissions";
import { AZIENDE_CREATE, BILLING_READ } from "@/lib/permissions";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AziendaWithScadenza extends Azienda {
  data_scadenza_dvr: string | null;
}

interface DashboardKpis {
  clienti_attivi: number;
  sopralluoghi_in_corso: number;
  sopralluoghi_completati: number;
  bozze: number;
  scadenze_imminenti: number;
}

type AccentKey = "primary" | "emerald" | "amber" | "sky" | "rose";

// ---------------------------------------------------------------------------
// Tokens / helpers
// ---------------------------------------------------------------------------

const ICON_TILE: Record<AccentKey, string> = {
  primary: "bg-[#eef4fb] text-primary",
  emerald: "bg-[rgba(21,190,83,0.15)] text-success",
  amber: "bg-[rgba(245,158,11,0.14)] text-warning",
  sky: "bg-[#eef4ff] text-info",
  rose: "bg-[rgba(186,26,26,0.1)] text-destructive",
};

const MONO_ACCENT: Record<AccentKey, string> = {
  primary: "bg-[#eef4fb] text-primary border-[rgba(0,61,116,0.15)]",
  emerald:
    "bg-[rgba(21,190,83,0.15)] text-success border-[rgba(21,190,83,0.3)]",
  amber:
    "bg-[rgba(245,158,11,0.14)] text-warning border-[rgba(245,158,11,0.3)]",
  sky: "bg-[#eef4ff] text-info border-[rgba(27,85,148,0.18)]",
  rose: "bg-[rgba(186,26,26,0.1)] text-destructive border-[rgba(186,26,26,0.25)]",
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  draft: {
    label: "Bozza",
    className:
      "bg-[#eef4fb] text-primary border-[rgba(0,61,116,0.15)]",
  },
  in_progress: {
    label: "In compilazione",
    className:
      "bg-[rgba(245,158,11,0.12)] text-warning border-[rgba(245,158,11,0.3)]",
  },
  completed: {
    label: "Completato",
    className:
      "bg-[rgba(21,190,83,0.18)] text-success border-[rgba(21,190,83,0.35)]",
  },
  firmato: {
    label: "Firmato",
    className:
      "bg-[rgba(21,190,83,0.18)] text-success border-[rgba(21,190,83,0.35)]",
  },
  in_revisione: {
    label: "In revisione",
    className:
      "bg-[rgba(245,158,11,0.12)] text-warning border-[rgba(245,158,11,0.3)]",
  },
};

function statusMeta(s: string) {
  return (
    STATUS_META[s] ?? {
      label: s,
      className: "bg-muted text-label border-border",
    }
  );
}

function initials(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\s&]/gu, "")
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return name.slice(0, 2).toUpperCase();
  const first = cleaned[0].charAt(0);
  const second = cleaned.length > 1 ? cleaned[1].charAt(0) : cleaned[0].charAt(1) ?? "";
  return (first + second).toUpperCase();
}

function pickAccent(seed: string): AccentKey {
  const palette: AccentKey[] = ["primary", "emerald", "amber", "sky", "rose"];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

function formatShortIt(iso: string): string {
  const d = parseApiDate(iso);
  if (!d) return "";
  const m = d
    .toLocaleDateString("it-IT", { month: "short" })
    .replace(".", "")
    .toLowerCase();
  return `${String(d.getDate()).padStart(2, "0")} ${m}`;
}

function formatRelativeIt(iso: string): string {
  // The API sends naive UTC; `new Date(iso)` would read it as local and put
  // every fresh record hours in the past (P2-2).
  const d = parseApiDate(iso);
  if (!d) return "";
  const delta = Math.round((Date.now() - d.getTime()) / 3600_000);
  if (delta < 1) return "poco fa";
  if (delta < 24) return `${delta}h fa`;
  const days = Math.floor(delta / 24);
  if (days === 1) return "ieri";
  if (days < 7) return `${days}g fa`;
  return formatShortIt(iso);
}

function progressForStatus(status: string): number {
  if (status === "firmato" || status === "completed") return 100;
  if (status === "in_revisione") return 92;
  if (status === "in_progress") return 58;
  if (status === "draft") return 14;
  return 0;
}

function progressFill(p: number): string {
  if (p >= 90) return "bg-success";
  if (p >= 60) return "bg-primary";
  if (p >= 30) return "bg-warning";
  return "bg-destructive";
}

// ---------------------------------------------------------------------------
// Tiny sub-components (kept inline — only used here)
// ---------------------------------------------------------------------------

type PipelineHighlight = "all" | "drafts" | "inProgress" | "completed";
type PipelineCounts = {
  total: number;
  drafts: number;
  inProgress: number;
  completed: number;
};

// A 3px bar that decomposes the portfolio across draft / in-progress /
// completed states. Each tile highlights *its own* segment (others dim to
// 20% opacity). The "Clienti attivi" tile passes highlight="all" — it IS
// the total, so every segment stays lit. Segment colors match the icon-tile
// colors of the corresponding KPI cards, so the bar is self-referential.
function PipelineBar({
  total,
  drafts,
  inProgress,
  completed,
  highlight,
}: PipelineCounts & { highlight: PipelineHighlight }) {
  if (total <= 0) return null;
  const segs: Array<{
    key: Exclude<PipelineHighlight, "all">;
    val: number;
    color: string;
  }> = [
    { key: "drafts", val: drafts, color: "#003d74" },
    { key: "inProgress", val: inProgress, color: "#9b6829" },
    { key: "completed", val: completed, color: "#108c3d" },
  ];
  return (
    <div
      className="mt-3 flex h-[3px] w-full overflow-hidden rounded-full bg-surface-high"
      aria-hidden
    >
      {segs.map((s) => {
        if (s.val <= 0) return null;
        const pct = Math.min(100, (s.val / total) * 100);
        const lit = highlight === "all" || highlight === s.key;
        return (
          <div
            key={s.key}
            className="h-full transition-opacity"
            style={{
              width: `${pct}%`,
              background: s.color,
              opacity: lit ? 1 : 0.2,
            }}
          />
        );
      })}
    </div>
  );
}

function KpiTile({
  label,
  value,
  accent,
  icon: Icon,
  delta,
  pipeline,
  highlight,
}: {
  label: string;
  value: number;
  accent: AccentKey;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  delta: React.ReactNode;
  pipeline: PipelineCounts;
  highlight: PipelineHighlight;
}) {
  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-white p-4 shadow-stripe-ambient transition-shadow hover:shadow-stripe-standard">
      <div className="flex items-center justify-between gap-2">
        <span className="type-eyebrow">{label}</span>
        <div
          className={cn(
            "grid h-7 w-7 place-items-center rounded-[7px]",
            ICON_TILE[accent],
          )}
        >
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
        </div>
      </div>
      <div className="mt-2.5 font-heading text-[30px] font-extrabold leading-[1.1] tracking-[-0.03em] tabular-nums text-foreground">
        {value}
      </div>
      <div className="mt-1 flex min-h-[16px] items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
        {delta}
      </div>
      <PipelineBar {...pipeline} highlight={highlight} />
    </div>
  );
}

function Mono({
  seed,
  accent,
  size = 34,
}: {
  seed: string;
  accent: AccentKey;
  size?: number;
}) {
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-md border font-heading font-bold",
        MONO_ACCENT[accent],
      )}
      style={{
        width: size,
        height: size,
        fontSize: size >= 38 ? 13 : 12.5,
      }}
    >
      {initials(seed)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

type FilterKey = "all" | "active" | "draft";

export default function DashboardPage() {
  const { apiFetch, isAuthenticated } = useApi();
  // A direct tenant documents its own company, not a portfolio of clients —
  // "Clienti attivi" is the wrong noun for a datore di lavoro (P2-1).
  const vocab = useTenantVocabulary();
  const { can } = usePermissions();
  const canCreateAzienda = can(AZIENDE_CREATE);

  const [aziende, setAziende] = useState<AziendaWithScadenza[]>([]);
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  useEffect(() => {
    if (!isAuthenticated) return;
    Promise.all([
      apiFetch<AziendaWithScadenza[]>("/api/v1/aziende").catch(
        () => [] as AziendaWithScadenza[],
      ),
      apiFetch<DashboardKpis>("/api/v1/aziende/dashboard/kpis").catch(
        () => null,
      ),
    ])
      .then(([a, k]) => {
        setAziende(a);
        setKpis(k);
      })
      .finally(() => setLoading(false));
  }, [apiFetch, isAuthenticated]);

  const stats = useMemo(() => {
    const total = kpis?.clienti_attivi ?? aziende.length;
    const inProgress =
      kpis?.sopralluoghi_in_corso ??
      aziende.filter((a) => a.survey_status === "in_progress").length;
    // Bug C: a "firmato" sopralluogo is the completed state semantically
    // (dashboard status pill, activity log "DVR completato", DVR 100%, and
    // wizard progress all already treat firmato == completed). The backend
    // KPI counter currently misses firmato, so we always count locally to
    // include it; if the backend ever rolls firmato into its own count the
    // Math.max keeps the higher of the two so we don't undercount.
    const localCompleted = aziende.filter(
      (a) =>
        a.survey_status === "completed" || a.survey_status === "firmato",
    ).length;
    const completed = kpis?.sopralluoghi_completati
      ? Math.max(kpis.sopralluoghi_completati, localCompleted)
      : localCompleted;
    const drafts =
      kpis?.bozze ?? aziende.filter((a) => a.survey_status === "draft").length;
    return { total, inProgress, completed, drafts };
  }, [aziende, kpis]);

  // Aziende panel: filter + search
  const visibleAziende = useMemo(() => {
    const byFilter = aziende.filter((a) => {
      if (filter === "all") return true;
      if (filter === "draft") return a.survey_status === "draft";
      if (filter === "active")
        return (
          a.survey_status === "in_progress" ||
          a.survey_status === "completed" ||
          a.survey_status === "firmato"
        );
      return true;
    });
    if (search.length < 2) return byFilter;
    const q = search.toLowerCase();
    return byFilter.filter(
      (a) =>
        a.ragione_sociale.toLowerCase().includes(q) ||
        (a.partita_iva?.toLowerCase().includes(q) ?? false) ||
        (a.sede_legale_citta?.toLowerCase().includes(q) ?? false) ||
        (a.sede_operativa_citta?.toLowerCase().includes(q) ?? false) ||
        (a.codice_ateco?.toLowerCase().includes(q) ?? false),
    );
  }, [aziende, filter, search]);

  // Da fare oggi — derived from drafts/in-progress sopralluoghi.
  // (DVR-in-scadenza items removed in Week 1 review — N2O non usa l'app per
  // i rinnovi annuali.)
  const todos = useMemo(() => {
    const items: Array<{
      id: string;
      aziendaId: string;
      title: string;
      sub: string;
      pill: { label: string; tone: "soon" | "info" | "ok" };
    }> = [];
    for (const a of aziende) {
      if (a.survey_status === "draft" || a.survey_status === "in_progress") {
        items.push({
          id: `sv-${a.id}`,
          aziendaId: a.id,
          title: `Completa sopralluogo · ${a.ragione_sociale}`,
          sub:
            a.survey_status === "draft"
              ? "Bozza da iniziare"
              : "Sopralluogo in corso",
          pill: {
            label: a.survey_status === "draft" ? "bozza" : "in corso",
            tone: "info",
          },
        });
      }
    }
    // Cap at 4
    return items.slice(0, 4);
  }, [aziende]);

  // Attività recente — top 3 by updated_at
  const activity = useMemo(() => {
    const sorted = [...aziende].sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
    );
    return sorted.slice(0, 3).map((a) => {
      const { label, tone, icon } = activityFor(a.survey_status);
      return {
        id: a.id,
        label,
        tone,
        icon,
        name: a.ragione_sociale,
        when: formatRelativeIt(a.updated_at),
      };
    });
  }, [aziende]);

  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString("it-IT", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }),
    [],
  );

  // The pill reads open sopralluoghi and overdue surveillance visits
  // (scadenze DVR were removed in the Week 1 review: N2O does not use the app
  // for annual renewals). It stays hidden until the alerts have answered, so
  // it never says "all good" above a list of overdue visits.
  const surveillance = useSurveillanceAlerts();
  const status = dashboardStatus({
    openSurveys: stats.inProgress,
    alerts: surveillance.loading
      ? { state: "loading" }
      : surveillance.error || !surveillance.data
        ? { state: "error" }
        : {
            state: "ready",
            overdue: surveillance.data.scadute.length,
            dueSoon: surveillance.data.in_scadenza.length,
          },
  });
  const hasUrgent = status?.tone === "danger";

  return (
    <div className="space-y-5 text-foreground">
      {/* --- Page head -------------------------------------------------- */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="type-h1">Dashboard</h1>
            {!loading && status && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                  hasUrgent
                    ? "border-[rgba(186,26,26,0.25)] bg-[rgba(186,26,26,0.08)] text-destructive"
                    : "border-[rgba(21,190,83,0.35)] bg-[rgba(21,190,83,0.15)] text-success",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    hasUrgent ? "bg-destructive" : "bg-success",
                  )}
                />
                {status.label}
              </span>
            )}
          </div>
          <p className="mt-2 text-[13.5px] font-medium text-muted-foreground">
            Panoramica dell&apos;attivit&agrave; · {todayLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateAzienda && (
            <Link
              href="/aziende/new"
              className="inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-[13px] font-semibold text-white shadow-stripe-ambient transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              {vocab.addCompany}
            </Link>
          )}
        </div>
      </div>

      {loading ? (
        <p className="type-body">Caricamento...</p>
      ) : (
        <>
          {/* --- KPI grid ------------------------------------------------ */}
          {/*
            Scadenze DVR KPI removed in Week 1 review (2026-04-24): N2O gestisce
            i rinnovi annuali con un foglio quote esterno, non vuole alert
            scadenze nell'app. La colonna "data_scadenza_dvr" resta in DB.
          */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <KpiTile
              label={vocab.activeCompanies}
              value={stats.total}
              accent="primary"
              icon={Building2}
              delta={
                stats.total > 0 ? (
                  <>portafoglio gestito</>
                ) : (
                  <>{vocab.noCompanies}</>
                )
              }
              pipeline={stats}
              highlight="all"
            />
            <KpiTile
              label="Sopralluoghi"
              value={stats.inProgress}
              accent="amber"
              icon={Users}
              delta={
                stats.inProgress > 0 ? (
                  <>
                    in compilazione ·{" "}
                    <strong className="font-semibold text-warning">
                      da chiudere
                    </strong>
                  </>
                ) : (
                  <>nessuno in corso</>
                )
              }
              pipeline={stats}
              highlight="inProgress"
            />
            <KpiTile
              label="Completati"
              value={stats.completed}
              accent="emerald"
              icon={FileCheck}
              delta={
                stats.completed > 0 ? (
                  <>pronti per generazione</>
                ) : (
                  <>nessuno ancora</>
                )
              }
              pipeline={stats}
              highlight="completed"
            />
            <KpiTile
              label="Bozze"
              value={stats.drafts}
              accent="primary"
              icon={FileText}
              delta={
                stats.drafts > 0 ? (
                  <Link
                    href="/aziende"
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:text-primary-hover"
                  >
                    riprendi <ArrowRight className="h-3 w-3" strokeWidth={2.5} />
                  </Link>
                ) : (
                  <>tutte completate</>
                )
              }
              pipeline={stats}
              highlight="drafts"
            />
          </div>

          {/* VDT health-surveillance alerts — self-hides when empty. */}
          <SurveillanceAlerts {...surveillance} />

          {/* --- Two-column layout -------------------------------------- */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
            {/* Aziende panel */}
            <section className="overflow-hidden rounded-md border border-border bg-white shadow-stripe-ambient">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
                <h2 className="flex items-center gap-2 font-heading text-[15px] font-semibold text-foreground">
                  {vocab.companiesHeading}
                  <span className="rounded-full bg-[#f0f4fa] px-2 py-0.5 text-[11.5px] font-bold text-muted-foreground">
                    {aziende.length}
                  </span>
                </h2>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { k: "all", l: "Tutte" },
                      { k: "active", l: "Attive" },
                      { k: "draft", l: "Bozze" },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.k}
                      type="button"
                      onClick={() => setFilter(o.k)}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors",
                        filter === o.k
                          ? "border-foreground bg-foreground text-white"
                          : "border-border bg-white text-muted-foreground hover:text-label",
                      )}
                    >
                      {o.l}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-b border-border px-4 py-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cerca per ragione sociale, partita IVA, comune..."
                    className="w-full rounded-md border border-border bg-muted py-2 pl-9 pr-3 text-[13px] text-foreground placeholder:text-[#94a3b8] outline-none transition-colors focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {visibleAziende.length === 0 ? (
                <p className="px-4 py-10 text-center text-[13.5px] text-muted-foreground">
                  {aziende.length === 0
                    ? "Nessuna azienda registrata"
                    : "Nessun risultato"}
                </p>
              ) : (
                <ul>
                  {visibleAziende.map((a) => {
                    const accent = pickAccent(a.id);
                    const sm = statusMeta(a.survey_status);
                    const progress = progressForStatus(a.survey_status);
                    const createdLabel = a.created_at
                      ? formatShortIt(a.created_at)
                      : "—";
                    const city =
                      a.sede_operativa_citta ?? a.sede_legale_citta ?? "—";
                    return (
                      <li key={a.id}>
                        {/* Six columns of meta do not fit a phone, so below `sm`
                            the row is two stacked bands — identity, then meta —
                            and the wrappers `contents` themselves away at `sm`
                            so the six leaves rejoin the original grid. */}
                        <Link
                          href={`/aziende/${a.id}`}
                          className="flex flex-col gap-2.5 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-muted sm:grid sm:grid-cols-[auto_minmax(0,1.6fr)_0.9fr_0.8fr_0.9fr_auto] sm:items-center sm:gap-4"
                        >
                          <div className="flex min-w-0 items-center gap-3 sm:contents">
                            <Mono seed={a.ragione_sociale} accent={accent} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13.5px] font-semibold text-foreground">
                                {a.ragione_sociale}
                              </div>
                              <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
                                <MapPin
                                  className="h-3 w-3 shrink-0 text-info"
                                  strokeWidth={2}
                                />
                                <span className="truncate">{city}</span>
                                {a.codice_ateco && (
                                  <>
                                    <span className="h-0.5 w-0.5 shrink-0 rounded-full bg-[#94a3b8]" />
                                    <span className="font-mono text-[11px] font-medium text-label">
                                      {a.codice_ateco}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-[#94a3b8] sm:hidden"
                              strokeWidth={2}
                            />
                          </div>
                          <div className="grid grid-cols-[1fr_auto_auto] items-end gap-x-4 gap-y-1 sm:contents">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-baseline justify-between text-[11px] text-muted-foreground">
                              <span>DVR</span>
                              <strong className="tabular-nums font-bold text-foreground">
                                {progress}%
                              </strong>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-surface-high">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  progressFill(progress),
                                )}
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="type-eyebrow mb-0.5 !text-[10px]">
                              Stato
                            </div>
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                                sm.className,
                              )}
                            >
                              {sm.label}
                            </span>
                          </div>
                          <div>
                            <div className="type-eyebrow mb-0.5 !text-[10px]">
                              Creata il
                            </div>
                            <div className="text-[12.5px] tabular-nums text-label">
                              {createdLabel}
                            </div>
                          </div>
                          </div>
                          <ChevronRight
                            className="hidden h-4 w-4 text-[#94a3b8] sm:block"
                            strokeWidth={2}
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Side stack: quick actions + todos + activity ------------- */}
            <aside className="flex flex-col gap-4">
              <QuickActionsPanel />
              <PlanUsagePanel />
              <TodosPanel todos={todos} />
              <ActivityPanel items={activity} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Side-stack panels
// ---------------------------------------------------------------------------

function QuickActionsPanel() {
  const vocab = useTenantVocabulary();
  const actions: Array<{
    label: string;
    sub: string;
    href: string;
    accent: AccentKey;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    {
      label: "Nuova azienda",
      sub: vocab.addCompanyHint,
      href: "/aziende/new",
      accent: "primary",
      icon: Plus,
    },
    {
      label: "Nuovo sopralluogo",
      sub: "compila wizard",
      href: "/aziende",
      accent: "emerald",
      icon: CheckCircle2,
    },
    {
      label: "Genera documenti",
      sub: "da sopralluogo",
      href: "/documents",
      accent: "sky",
      icon: FilePlus2,
    },
  ];
  return (
    <section className="overflow-hidden rounded-md border border-border bg-white shadow-stripe-ambient">
      <div className="border-b border-border px-4 py-3">
        <h3 className="font-heading text-[14px] font-semibold text-foreground">
          Azioni rapide
        </h3>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3">
        {actions.map((a) => {
          const Icon = a.icon;
          return (
            <Link
              key={a.label}
              href={a.href}
              className="flex flex-col items-start gap-2 rounded-md border border-border bg-gradient-to-b from-white to-[#fbfcfe] p-3 transition-[border-color,box-shadow] hover:border-[#d6dde7] hover:shadow-stripe-ambient"
            >
              <div
                className={cn(
                  "grid h-7 w-7 place-items-center rounded-[7px]",
                  ICON_TILE[a.accent],
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2} />
              </div>
              <div>
                <div className="text-[12.5px] font-semibold text-foreground">
                  {a.label}
                </div>
                <div className="text-[11px] font-medium text-[#94a3b8]">
                  {a.sub}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Plan and consumption, one panel deep in the operator's daily view.
 *
 * The same readings as `/billing`, using the same `Meter` so the two never
 * diverge. Self-hides while the entitlements request is in flight and when it
 * failed — a usage panel that guesses is worse than no usage panel.
 */
function PlanUsagePanel() {
  const { entitlements, loading } = useEntitlementsContext();
  const vocab = useTenantVocabulary();
  const { can } = usePermissions();
  // Same rule as the sidebar badge: a role without billing visibility gets no
  // plan panel rather than a panel it cannot act on.
  if (!can(BILLING_READ)) return null;
  if (loading || !entitlements) return null;

  const ent = entitlements;
  // The two channels meter different things: a consultant plan caps the client
  // companies it may keep active, a direct plan caps its own sedi. Same rows in
  // `usage`, different ceiling — and `vocab` supplies the right noun.
  const isDirect = ent.account_type === "direct";
  const unitsTotal = isDirect ? ent.max_sites : ent.usage.max_companies;
  const unitsPercent = isDirect
    ? percentOf(ent.usage.active_companies, ent.max_sites)
    : companiesPercent(ent.usage);

  return (
    <section className="overflow-hidden rounded-md border border-border bg-white shadow-stripe-ambient">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h3 className="font-heading text-[14px] font-semibold text-foreground">
          Abbonamento
        </h3>
        <StatusPill status={ent.status} className="px-2 py-0.5 text-[10.5px]" />
      </div>
      <div className="space-y-4 p-4">
        <p className="text-[13.5px] font-semibold text-foreground">
          {planDisplayName(ent)}
        </p>

        {ent.subscribed ? (
          <>
            <Meter
              icon={<Zap className="h-4 w-4" />}
              label="Crediti AI usati"
              used={ent.usage.ai_credits_used}
              total={ent.usage.ai_credits_allowance}
              percent={creditsPercent(ent.usage)}
            />
            <Meter
              icon={<Building2 className="h-4 w-4" />}
              label={vocab.activeCompanies}
              used={ent.usage.active_companies}
              total={unitsTotal}
              percent={unitsPercent}
            />
          </>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">
            Attiva un abbonamento per vedere i consumi del periodo.
          </p>
        )}

        <Link
          href="/billing"
          className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:text-primary-hover"
        >
          Gestisci abbonamento
          <ArrowRight className="h-3 w-3" strokeWidth={2.5} />
        </Link>
      </div>
    </section>
  );
}

function TodosPanel({
  todos,
}: {
  todos: Array<{
    id: string;
    aziendaId: string;
    title: string;
    sub: string;
    pill: { label: string; tone: "soon" | "info" | "ok" };
  }>;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-white shadow-stripe-ambient">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h3 className="flex items-center gap-2 font-heading text-[14px] font-semibold text-foreground">
          Da fare oggi
          <span className="rounded-full bg-[#f0f4fa] px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
            {todos.length}
          </span>
        </h3>
        <Link
          href="/aziende"
          className="-my-1 py-1 text-[11.5px] font-semibold text-muted-foreground hover:text-primary"
        >
          Tutti →
        </Link>
      </div>
      {todos.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12.5px] text-[#94a3b8]">
          Nulla di urgente.
        </p>
      ) : (
        <ul>
          {todos.map((t) => {
            const pillCls =
              t.pill.tone === "soon"
                ? "bg-[rgba(186,26,26,0.1)] text-destructive"
                : t.pill.tone === "ok"
                  ? "bg-[rgba(21,190,83,0.15)] text-success"
                  : "bg-[#eef4fb] text-primary";
            return (
              <li
                key={t.id}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-dashed border-border px-4 py-2.5 last:border-b-0"
              >
                <Link
                  href={`/aziende/${t.aziendaId}`}
                  className="grid h-[18px] w-[18px] place-items-center rounded-[5px] border-[1.5px] border-[#94a3b8] bg-white transition-colors hover:border-primary hover:bg-[#eef4fb]"
                  aria-label="Marca come fatto"
                >
                  <Check
                    className="h-2.5 w-2.5 opacity-0 transition-opacity"
                    strokeWidth={3}
                  />
                </Link>
                <div className="min-w-0">
                  <Link
                    href={`/aziende/${t.aziendaId}`}
                    className="block truncate text-[12.5px] font-semibold text-foreground hover:text-primary"
                  >
                    {t.title}
                  </Link>
                  <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                    {t.sub}
                  </p>
                </div>
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold",
                    pillCls,
                  )}
                >
                  {t.pill.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ActivityPanel({
  items,
}: {
  items: Array<{
    id: string;
    label: string;
    tone: "ok" | "info" | "warn";
    icon: "check" | "plus" | "warn";
    name: string;
    when: string;
  }>;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-white shadow-stripe-ambient">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h3 className="font-heading text-[14px] font-semibold text-foreground">
          Attività recente
        </h3>
        <Link
          href="/aziende"
          className="-my-1 py-1 text-[11.5px] font-semibold text-muted-foreground hover:text-primary"
        >
          Tutto →
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12.5px] text-[#94a3b8]">
          Nessuna attività di recente.
        </p>
      ) : (
        <ul className="py-1">
          {items.map((f) => {
            const toneCls =
              f.tone === "ok"
                ? "bg-[rgba(21,190,83,0.15)] text-success"
                : f.tone === "warn"
                  ? "bg-[rgba(245,158,11,0.14)] text-warning"
                  : "bg-[#eef4fb] text-primary";
            const Ico =
              f.icon === "check"
                ? CheckCircle2
                : f.icon === "warn"
                  ? AlertTriangle
                  : Plus;
            return (
              <li
                key={f.id}
                className="grid grid-cols-[28px_1fr] gap-2.5 px-4 py-2.5"
              >
                <span
                  className={cn(
                    "grid h-7 w-7 place-items-center rounded-full",
                    toneCls,
                  )}
                >
                  <Ico className="h-3.5 w-3.5" strokeWidth={2.2} />
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] leading-[1.35] text-foreground">
                    {f.label}{" "}
                    <strong className="font-semibold">{f.name}</strong>
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-medium text-[#94a3b8]">
                    {f.when}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function activityFor(status: string): {
  label: string;
  tone: "ok" | "info" | "warn";
  icon: "check" | "plus" | "warn";
} {
  switch (status) {
    case "firmato":
    case "completed":
      return { label: "DVR completato ·", tone: "ok", icon: "check" };
    case "in_progress":
      return { label: "Sopralluogo aggiornato ·", tone: "info", icon: "plus" };
    case "in_revisione":
      return { label: "Revisione in corso ·", tone: "warn", icon: "warn" };
    default:
      return { label: "Nuova azienda ·", tone: "info", icon: "plus" };
  }
}
