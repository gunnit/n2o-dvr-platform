"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import type { Azienda } from "@/types";
import { apiCall } from "@/lib/api-client";
import { ClientsTable, type ClientFilter } from "@/components/aziende/clients-table";
import { EmptyStateCard } from "@/components/ui/empty-state";
import { surveyStatusKey, type SurveyStatusKey } from "@/lib/ui/status-map";

// Same chips and order as every other clients table, in the masculine
// ("sopralluoghi"). The draft chip is named like the badge in its rows.
const FILTERS: ClientFilter[] = [
  { id: "all", label: "Tutti" },
  { id: "draft", label: "Bozze" },
  { id: "in_progress", label: "In corso" },
  { id: "in_revisione", label: "In revisione" },
  { id: "completed", label: "Completati" },
];

const CTA_LABEL: Record<SurveyStatusKey, string> = {
  draft: "Avvia sopralluogo",
  in_progress: "Continua",
  in_revisione: "Rivedi",
  completed: "Rivedi",
  firmato: "Rivedi",
};

export default function SurveyPage() {
  const [aziende, setAziende] = useState<Azienda[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiCall<Azienda[]>("/api/v1/aziende")
      .then(setAziende)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-h1">Sopralluoghi</h1>
        <p className="type-body mt-2">
          Seleziona un&apos;azienda per avviare o continuare il sopralluogo
          digitale.
        </p>
      </div>

      {loading ? (
        <p className="type-body">Caricamento...</p>
      ) : aziende.length === 0 ? (
        <EmptyStateCard
          icon={ClipboardList}
          title="Nessuna azienda registrata"
          body="Un sopralluogo parte sempre da un cliente. Registrane uno per iniziare a raccogliere i dati."
          action={
            <Link
              href="/aziende/new"
              className="inline-flex h-9 items-center rounded-md border border-border bg-white px-3 text-13 font-medium text-label transition-colors hover:border-muted-foreground/40"
            >
              Aggiungi azienda
            </Link>
          }
        />
      ) : (
        <ClientsTable
          clients={aziende}
          filters={FILTERS}
          searchPlaceholder="Cerca azienda, ATECO, città…"
          hrefFor={(a) => `/survey/${a.id}`}
          actionLabel={(a) => CTA_LABEL[surveyStatusKey(a.survey_status)]}
          label="Elenco sopralluoghi"
        />
      )}
    </div>
  );
}
