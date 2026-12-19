"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import type { Azienda } from "@/types";
import { useApi } from "@/hooks/use-api";
import { ClientsTable } from "@/components/aziende/clients-table";
import { LoadError } from "@/components/ui/load-error";
import { listPhase } from "@/lib/list-phase";
import { useTenantVocabulary } from "@/hooks/use-tenant-vocabulary";
import { useEntitlementsContext } from "@/components/billing/entitlements-provider";
import { Callout } from "@/components/ui/callout";
import { usePermissions } from "@/hooks/use-permissions";
import { AZIENDE_CREATE } from "@/lib/permissions";

export default function AziendePage() {
  const { apiFetch, isAuthenticated } = useApi();
  // "May I add one?" is a capability, not a role: the check moves with the
  // matrix in `lib/permissions` instead of being re-guessed at each button.
  const { can } = usePermissions();
  const canCreate = can(AZIENDE_CREATE);
  const vocab = useTenantVocabulary();
  const [aziende, setAziende] = useState<Azienda[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    apiFetch<Azienda[]>("/api/v1/aziende")
      .then((rows) => {
        setAziende(rows);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [apiFetch, isAuthenticated, attempt]);
  const retry = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };
  const phase = listPhase({ loading, failed, count: aziende.length });

  // Plan usage, shown next to the heading. A consultant is metered on client
  // companies, a direct tenant on its own sedi — the same rows, a different
  // ceiling (INV-4).
  const { entitlements } = useEntitlementsContext();
  const isDirect = entitlements?.account_type === "direct";
  // A direct tenant's meter is the *row count* — `_ensure_can_add_azienda`
  // counts `aziende` rows against `max_sites`, so the pill has to count the
  // same thing or it contradicts the 402. `usage.active_companies` is the Model
  // A meter (companies with a document this period) and reads as 0 for a direct
  // tenant that owns two sedi, which is simply the wrong number here.
  const unitsUsed = isDirect
    ? aziende.length
    : (entitlements?.usage.active_companies ?? aziende.length);
  const unitsTotal = isDirect
    ? (entitlements?.max_sites ?? null)
    : (entitlements?.usage.max_companies ?? null);
  // An unsubscribed tenant has every limit null, which rendered as "∞" — while
  // the server refuses to create even the first one. Show the state instead of
  // a ceiling nobody holds.
  const showUsagePill = entitlements !== null && entitlements.subscribed;
  /**
   * Creating a company is never blocked for a consultant: the contract meters
   * *active* companies at generation time, so a studio may register a prospect
   * it has not started documenting. A direct tenant's sedi are a hard count, so
   * that one does block — but only once the backend actually enforces.
   */
  const siteLimitReached =
    entitlements !== null &&
    entitlements.enforced &&
    isDirect &&
    entitlements.max_sites !== null &&
    aziende.length >= entitlements.max_sites;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="type-h1">{vocab.companiesTitle}</h1>
            {showUsagePill ? (
              <Link
                href="/billing"
                className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-semibold text-label transition-colors hover:border-primary/40 hover:text-primary"
                title="Incluse nel tuo piano"
              >
                <span className="tnum">
                  {unitsUsed} / {unitsTotal === null ? "∞" : unitsTotal}
                </span>{" "}
                {vocab.activeCompanies.toLowerCase()}
              </Link>
            ) : entitlements && !entitlements.subscribed ? (
              <Link
                href="/billing"
                className="inline-flex min-h-6 items-center rounded-full border border-[rgba(155,104,41,0.3)] bg-[rgba(155,104,41,0.12)] px-2.5 py-0.5 text-xs font-semibold text-warning-ink transition-colors hover:border-[rgba(155,104,41,0.5)]"
              >
                Nessun piano attivo
              </Link>
            ) : null}
          </div>
          <p className="type-body mt-2">
            {vocab.listLead}
            {aziende.length > 0 && (
              <>
                {" · "}
                <span className="tnum">{aziende.length}</span>{" "}
                {aziende.length === 1 ? "azienda" : "aziende"}
              </>
            )}
          </p>
        </div>
        {canCreate &&
          (siteLimitReached ? (
            <span
              className="inline-flex h-10 cursor-not-allowed items-center gap-2 rounded-md border border-border bg-muted px-4 text-sm font-medium text-muted-foreground"
              title="Hai raggiunto il numero di sedi incluse nel piano"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              {vocab.addCompany}
            </span>
          ) : (
            <Link
              href="/aziende/new"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Nuova Azienda
            </Link>
          ))}
      </div>

      {siteLimitReached && (
        <Callout tone="warn" dense>
          Hai registrato tutte le sedi incluse nel piano.{" "}
          <Link href="/billing" className="font-semibold underline underline-offset-2">
            Aggiorna il piano
          </Link>{" "}
          per aggiungerne altre.
        </Callout>
      )}

      {phase === "loading" ? (
        <p className="type-body">Caricamento...</p>
      ) : phase === "error" ? (
        <LoadError what="l'elenco delle aziende" onRetry={retry} />
      ) : phase === "empty" ? (
        <div className="rounded-md border border-border bg-white p-14 text-center">
          <Building2 className="mx-auto mb-4 h-10 w-10 text-muted-foreground/40" strokeWidth={1.5} />
          <p className="type-body">Nessuna azienda registrata</p>
          {canCreate && !siteLimitReached && (
            <Link
              href="/aziende/new"
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Aggiungi la prima azienda
            </Link>
          )}
        </div>
      ) : (
        <ClientsTable
          clients={aziende}
          hrefFor={(a) => `/aziende/${a.id}`}
        />
      )}
    </div>
  );
}
