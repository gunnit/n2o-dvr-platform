"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Plus,
  Zap,
} from "lucide-react";

import type { Azienda } from "@/types";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import { companiesPercent, creditsPercent } from "@/lib/billing";
import { useTenantVocabulary } from "@/hooks/use-tenant-vocabulary";
import { ClientsTable } from "@/components/aziende/clients-table";
import { TodoList } from "@/components/dashboard/todo-list";
import { useSurveillanceAlerts } from "@/components/dashboard/surveillance-alerts";
import { buttonVariants } from "@/components/ui/button";
import { EmptyStateCard } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { listPhase } from "@/lib/list-phase";
import { FigureStrip } from "@/components/ui/figure-strip";
import { dashboardStatus } from "@/lib/dashboard-status";
import {
  dashboardFigures,
  dashboardTodos,
  portfolioStats,
  type DashboardKpis,
} from "@/lib/dashboard-todos";
import { sortClients } from "@/lib/clients-table";
import { formatRelative } from "@/lib/ui/relative-time";
import { TONE_CHIP } from "@/lib/ui/tones";
import {
  Meter,
  StatusPill,
  percentOf,
  planDisplayName,
} from "@/components/billing/billing-ui";
import { useEntitlementsContext } from "@/components/billing/entitlements-provider";
import { usePermissions } from "@/hooks/use-permissions";
import { AZIENDE_CREATE, BILLING_READ } from "@/lib/permissions";

/**
 * The dashboard, top to bottom in the order an operator needs it:
 *
 *   1. "Da fare": what is waiting on them (overdue visits, open surveys).
 *   2. Four figures on one unboxed strip.
 *   3. The clients, in the same table as the Aziende page.
 *   4. Recent activity and the subscription, side by side.
 *
 * It used to open with four boxed KPI tiles, put the visit alerts under them
 * and split everything else between a client list and a 340px side column
 * that began with three "Azioni rapide" shortcuts to pages already in the
 * sidebar. The rules (order of the list, the counts, the table) live in
 * `lib/dashboard-todos.ts` and `lib/clients-table.ts`.
 */

/** Rows of the clients table before "Vedi tutte". */
const CLIENT_ROWS = 8;

export default function DashboardPage() {
  const { apiFetch, isAuthenticated } = useApi();
  // A direct tenant documents its own company, not a portfolio of clients:
  // "Clienti attivi" is the wrong noun for a datore di lavoro (P2-1).
  const vocab = useTenantVocabulary();
  const { can } = usePermissions();
  const canCreateAzienda = can(AZIENDE_CREATE);

  const [aziende, setAziende] = useState<Azienda[]>([]);
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    // The figures can be missing (the strip falls back to the list); the
    // list cannot: without it the page would report an empty portfolio.
    let listFailed = false;
    Promise.all([
      apiFetch<Azienda[]>("/api/v1/aziende").catch(() => {
        listFailed = true;
        return [] as Azienda[];
      }),
      apiFetch<DashboardKpis>("/api/v1/aziende/dashboard/kpis").catch(
        () => null,
      ),
    ])
      .then(([a, k]) => {
        if (!listFailed) setAziende(a);
        setKpis(k);
        setFailed(listFailed);
      })
      .finally(() => setLoading(false));
  }, [apiFetch, isAuthenticated, attempt]);
  const retry = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };
  const phase = listPhase({ loading, failed, count: aziende.length });

  const stats = useMemo(() => portfolioStats(aziende, kpis), [aziende, kpis]);

  // One request feeds the status pill and the "Da fare" list, so the two
  // cannot disagree. (DVR expiry dates are deliberately not listed: N2O does
  // not use the app for annual renewals, Week 1 review of 2026-04-24.)
  const surveillance = useSurveillanceAlerts();
  const visits: "loading" | "error" | "ready" = surveillance.loading
    ? "loading"
    : surveillance.error || !surveillance.data
      ? "error"
      : "ready";
  const status = dashboardStatus({
    openSurveys: stats.inProgress,
    alerts:
      visits === "ready" && surveillance.data
        ? {
            state: "ready",
            overdue: surveillance.data.scadute.length,
            dueSoon: surveillance.data.in_scadenza.length,
          }
        : { state: visits === "loading" ? "loading" : "error" },
  });
  const hasUrgent = status?.tone === "danger";

  const todos = useMemo(
    () =>
      dashboardTodos({
        overdue: surveillance.data?.scadute ?? [],
        dueSoon: surveillance.data?.in_scadenza ?? [],
        clients: aziende,
      }),
    [surveillance.data, aziende],
  );

  // The three clients touched last.
  const activity = useMemo(
    () =>
      sortClients(aziende, { key: "aggiornamento", dir: "desc" })
        .slice(0, 3)
        .map((a) => ({
          id: a.id,
          name: a.ragione_sociale,
          when: formatRelative(a.updated_at),
          ...activityFor(a.survey_status),
        })),
    [aziende],
  );

  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString("it-IT", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }),
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-h1">Dashboard</h1>
            {phase !== "loading" && phase !== "error" && status && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-xs font-medium",
                  hasUrgent ? TONE_CHIP.danger : TONE_CHIP.success,
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    hasUrgent ? "bg-destructive" : "bg-success",
                  )}
                />
                {status.label}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-13 text-muted-foreground">
            Panoramica dell&apos;attivit&agrave; · {todayLabel}
          </p>
        </div>

        {canCreateAzienda && (
          <Link
            href="/aziende/new"
            className={cn(buttonVariants({ size: "lg" }))}
          >
            <Plus aria-hidden strokeWidth={2} />
            {vocab.addCompany}
          </Link>
        )}
      </div>

      {phase === "loading" ? (
        <p className="type-body">Caricamento...</p>
      ) : phase === "error" ? (
        <LoadError what="l'elenco delle aziende" onRetry={retry} />
      ) : (
        <>
          <TodoList
            items={todos}
            visits={visits}
            windowDays={surveillance.data?.window_days ?? 60}
          />

          <FigureStrip
            label="Riepilogo del portafoglio"
            columns={4}
            figures={dashboardFigures(stats, vocab.activeCompanies)}
          />

          <section aria-labelledby="dashboard-clienti" className="space-y-3">
            <h2 id="dashboard-clienti" className="type-h2">
              {vocab.companiesHeading}
            </h2>
            {phase === "empty" ? (
              <EmptyStateCard
                icon={Building2}
                title="Nessuna azienda registrata"
                body="Registra la prima azienda per avviare un sopralluogo e generare i documenti."
                action={
                  canCreateAzienda ? (
                    <Link
                      href="/aziende/new"
                      className={cn(buttonVariants({ variant: "outline" }))}
                    >
                      <Plus aria-hidden strokeWidth={2} />
                      {vocab.addCompany}
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <ClientsTable
                clients={aziende}
                hrefFor={(a) => `/aziende/${a.id}`}
                limit={CLIENT_ROWS}
                moreHref="/aziende"
              />
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <ActivityPanel items={activity} />
            <PlanUsagePanel />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bottom panels
// ---------------------------------------------------------------------------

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
    <section className="overflow-hidden rounded-md border border-border bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="type-h2">Abbonamento</h2>
        <StatusPill status={ent.status} className="px-2 py-0.5 text-13" />
      </div>
      <div className="space-y-4 p-4">
        <p className="text-13 font-semibold text-foreground">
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
          <p className="text-13 text-muted-foreground">
            Attiva un abbonamento per vedere i consumi del periodo.
          </p>
        )}

        <Link
          href="/billing"
          className="inline-flex min-h-6 items-center gap-1 text-13 font-medium text-primary hover:text-primary-hover"
        >
          Gestisci abbonamento
          <ArrowRight aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
        </Link>
      </div>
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
    name: string;
    when: string;
  }>;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-border bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="type-h2">Attività recente</h2>
        <Link
          href="/aziende"
          className="inline-flex min-h-6 items-center gap-1 text-13 font-medium text-primary hover:text-primary-hover"
        >
          Tutte le aziende
          <ArrowRight aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-13 text-muted-foreground">
          Nessuna attività di recente.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const Icon =
              item.tone === "ok"
                ? CheckCircle2
                : item.tone === "warn"
                  ? AlertTriangle
                  : Plus;
            return (
              <li key={item.id}>
                <Link
                  href={`/aziende/${item.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <Icon
                    aria-hidden
                    className={cn(
                      "h-4 w-4 shrink-0",
                      item.tone === "ok"
                        ? "text-success"
                        : item.tone === "warn"
                          ? "text-warning"
                          : "text-info",
                    )}
                    strokeWidth={2}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="text-muted-foreground">{item.label}</span>{" "}
                    <span className="font-medium text-foreground">
                      {item.name}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-13 text-muted-foreground">
                    {item.when}
                  </span>
                </Link>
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
} {
  switch (status) {
    case "firmato":
    case "completed":
      return { label: "DVR completato ·", tone: "ok" };
    case "in_progress":
      return { label: "Sopralluogo aggiornato ·", tone: "info" };
    case "in_revisione":
      return { label: "Revisione in corso ·", tone: "warn" };
    default:
      return { label: "Nuova azienda ·", tone: "info" };
  }
}
