"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { RischiEditor } from "@/components/rischi/rischi-editor";
import type { Ambiente, Attrezzatura, Azienda } from "@/types";

/**
 * Standalone Valutazione Rischi page.
 *
 * Replaces the in-wizard step-rischi (extracted 2026-04-30 per admin
 * feedback #2 + #5: "rischio è una pagina a sé, non uno step", and the
 * wizard column is too narrow for a meaningful risk table). The page lives
 * inside the (dashboard) route group so it inherits the auth guard +
 * sidebar, and sits in the layout's normal column.
 */
export default function RiskAssessmentPage() {
  const params = useParams<{ aziendaId: string }>();
  const aziendaId = params.aziendaId;
  const router = useRouter();
  const { apiFetch, isAuthenticated } = useApi();

  // What was loaded, and what failed, is kept with the company it is about:
  // a page that moves to another company shows "Caricamento…" until that
  // one has arrived, never the data of the one before.
  const [loaded, setLoaded] = useState<{
    aziendaId: string;
    azienda: Azienda;
    ambienti: Ambiente[];
    attrezzature: Attrezzatura[];
  } | null>(null);
  const [failed, setFailed] = useState<{
    aziendaId: string;
    message: string;
  } | null>(null);
  const current = loaded?.aziendaId === aziendaId ? loaded : null;
  const loadError = failed?.aziendaId === aziendaId ? failed.message : null;
  const azienda = current?.azienda ?? null;

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    Promise.all([
      apiFetch<Azienda>(`/api/v1/aziende/${aziendaId}`),
      apiFetch<Ambiente[]>(`/api/v1/aziende/${aziendaId}/ambienti`).catch(
        () => [] as Ambiente[],
      ),
      apiFetch<Attrezzatura[]>(
        `/api/v1/aziende/${aziendaId}/attrezzature`,
      ).catch(() => [] as Attrezzatura[]),
    ])
      .then(([az, amb, att]) => {
        if (cancelled) return;
        setLoaded({ aziendaId, azienda: az, ambienti: amb, attrezzature: att });
        setFailed(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setFailed({
          aziendaId,
          message:
            err instanceof Error ? err.message : "Errore nel caricamento",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, aziendaId, isAuthenticated]);

  const ragioneSociale = useMemo(
    () => azienda?.ragione_sociale ?? `Azienda ${aziendaId}`,
    [azienda, aziendaId],
  );

  return (
    // Inside the layout's own gutter, like every other page. The editor no
    // longer needs more: its table folds to two-line rows below `xl`.
    <div className="min-w-0 space-y-6">
      <div className="space-y-3">
        <Link
          href={`/aziende/${aziendaId}?tab=rischi`}
          className="-mb-1 inline-flex items-center gap-1.5 text-13 font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          {ragioneSociale}
        </Link>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-13 text-muted-foreground">
              D.Lgs. 81/2008 · Indice I = 2D + P
            </p>
            <h1 className="mt-1 type-h1">Valutazione Rischi</h1>
            <p className="text-sm text-muted-foreground">
              {loadError
                ? `Azienda ${aziendaId} (metadati non disponibili)`
                : ragioneSociale}
            </p>
          </div>
          <Button
            type="button"
            onClick={() => router.push(`/aziende/${aziendaId}?tab=rischi`)}
          >
            Salva e torna all&apos;azienda
          </Button>
        </div>
      </div>

      <div>
        {loadError ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
            {loadError}
          </div>
        ) : !current ? (
          <p className="text-sm text-muted-foreground">Caricamento…</p>
        ) : (
          <RischiEditor
            aziendaId={aziendaId}
            ambienti={current.ambienti}
            attrezzature={current.attrezzature}
          />
        )}
      </div>
    </div>
  );
}
