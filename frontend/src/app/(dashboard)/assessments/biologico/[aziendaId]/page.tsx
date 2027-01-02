"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  BiologicoForm,
  type BiologicoResult,
  type BiologicoState,
} from "@/components/assessments/biologico/biologico-form";
import {
  loadBiologico,
  type BiologicoLoaded,
  type BiologicoSummary,
} from "@/components/assessments/biologico/biologico-load";
import { LoadError } from "@/components/ui/load-error";
import { apiCall } from "@/lib/api-client";

/**
 * Valutazione Rischio Biologico — settori alimentare / asilo / dentisti.
 * US-3.15, D.Lgs. 81/2008 Titolo X + Reg. CE 852/2004 (alimentare).
 *
 * Next.js 16 — params is a Promise (unwrap via React.use).
 */
export default function BiologicoAssessmentPage({
  params,
}: {
  params: Promise<{ aziendaId: string }>;
}) {
  const { aziendaId } = use(params);

  // The form stays closed until the saved valutazioni have been read: see
  // `loadBiologico` for what a save would otherwise overwrite.
  const [loaded, setLoaded] = useState<BiologicoLoaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped by "Riprova" to run the load again.
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<BiologicoState | null>(null);
  const [result, setResult] = useState<BiologicoResult | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<BiologicoSummary[]>([]);

  // --------------------------------------------------------------- Load
  useEffect(() => {
    let cancelled = false;
    loadBiologico(aziendaId, apiCall)
      .then((data) => {
        if (cancelled) return;
        setLoaded(data);
        setSavedSummary(data.summary);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [aziendaId, attempt]);

  const retry = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  const pageSubtitle = useMemo(() => {
    if (loaded) return loaded.azienda.ragione_sociale ?? `Azienda ${aziendaId}`;
    return loadFailed ? `Azienda ${aziendaId}` : "Caricamento…";
  }, [loaded, aziendaId, loadFailed]);

  // --------------------------------------------------------------- Save
  const save = useCallback(async () => {
    if (!state || !result) return;
    setSaving(true);
    setSaveMessage(null);

    // The Biologico assessment persistence endpoint is still being built
    // (Wave 1.2). In the meantime we keep the draft in localStorage (handled
    // by the form component) and attempt a best-effort POST — if the endpoint
    // returns 404 we surface a non-blocking notice so operators know the
    // draft is safe locally.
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

      const risposteList = Object.entries(state.risposte).map(
        ([id, risposta]) => ({ id, risposta }),
      );

      const body = {
        settore: state.settore,
        risposte_checklist: risposteList,
        protocollo_sanitario: state.protocolloSanitario || null,
        livello_rischio: result.livello,
        // The upsert overwrites every field: send the edited lists each time.
        agenti_identificati: state.agenti,
        dpi_richiesti: state.dpi.map((descrizione) => ({ descrizione })),
      };

      const res = await fetch(
        `${apiUrl}/api/v1/aziende/${aziendaId}/biologico-valutazioni`,
        {
          method: "POST",
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              }
            : { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`API ${res.status}: ${txt}`);
      }
      const saved = (await res.json()) as {
        settore: string;
        livello_rischio: string | null;
        created_at: string;
      };
      // Refresh the "valutazioni archiviate" summary so the new save appears.
      setSavedSummary((prev) => {
        const filtered = prev.filter((r) => r.settore !== saved.settore);
        return [
          ...filtered,
          {
            settore: saved.settore,
            livello: saved.livello_rischio,
            updated_at: saved.created_at,
          },
        ];
      });
      setSaveMessage(
        `Valutazione salvata: livello ${result.livello} (rapporto ${(
          result.ratio * 100
        ).toFixed(0)}%).`,
      );
      setDirty(false);
    } catch (err) {
      setSaveMessage(
        err instanceof Error
          ? `Errore salvataggio: ${err.message}. La bozza resta in locale.`
          : "Errore sconosciuto. La bozza resta in locale.",
      );
    } finally {
      setSaving(false);
    }
  }, [aziendaId, state, result]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-13 text-muted-foreground">
            <Badge variant="secondary">Allegato Rischio Biologico</Badge>
            <span>D.Lgs. 81/2008 · Titolo X</span>
            {dirty && (
              <Badge
                variant="outline"
                className="border-[rgba(155,104,41,0.34)] bg-[rgba(155,104,41,0.1)] text-warning-ink"
              >
                Modifiche non salvate
              </Badge>
            )}
          </div>
          <h1 className="mt-2 type-h1">
            Valutazione Rischio Biologico
          </h1>
          <p className="text-sm text-muted-foreground">{pageSubtitle}</p>
        </div>
      </div>

      {savedSummary.length > 0 && (
        <Card className="border-[rgba(16,140,61,0.26)] bg-[rgba(16,140,61,0.05)]">
          <CardContent className="py-3">
            <p className="text-13 font-medium text-success-ink">
              Valutazioni archiviate
            </p>
            <ul className="mt-2 grid grid-cols-1 gap-2 text-13 sm:grid-cols-3">
              {savedSummary.map((s) => (
                <li
                  key={s.settore}
                  className="flex items-center justify-between rounded-md bg-background px-3 py-2 ring-1 ring-border"
                >
                  <span className="capitalize">{s.settore}</span>
                  {s.livello ? (
                    <Badge variant="outline">{s.livello}</Badge>
                  ) : (
                    <Badge variant="secondary">—</Badge>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {loadFailed && (
        <LoadError what="le valutazioni archiviate" onRetry={retry} />
      )}

      {loaded && (
        <>
          <BiologicoForm
            aziendaId={aziendaId}
            saved={loaded.extras}
            onStateChange={setState}
            onResultChange={setResult}
            onDirtyChange={setDirty}
          />

          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div>
                <p className="text-sm font-medium">Salva valutazione</p>
                <p className="text-13 text-muted-foreground">
                  {result
                    ? `Livello corrente: ${result.livello}. ${
                        result.unanswered.length > 0
                          ? `Controlli ancora senza risposta: ${result.unanswered.length}.`
                          : "Tutti i controlli sono stati valutati."
                      }`
                    : "Compila la checklist per attivare il salvataggio."}
                </p>
                {saveMessage && (
                  <p
                    className={cn(
                      "mt-1 text-13",
                      saveMessage.startsWith("Errore")
                        ? "text-destructive"
                        : "text-success-ink",
                    )}
                  >
                    {saveMessage}
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button disabled={!state || !result || saving} onClick={save}>
                  {saving ? "Salvataggio…" : "Salva valutazione"}
                </Button>
              </div>
            </CardContent>
          </Card>

          <p className="text-13 text-muted-foreground">
            Bozza salvata in locale (chiave: <code>biologico-draft-{aziendaId}</code>)
          </p>
        </>
      )}
    </div>
  );
}
