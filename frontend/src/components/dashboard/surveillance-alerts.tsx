"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";

/**
 * Mandatory VDT health-surveillance alerts (US-3.5): the request and its types.
 *
 * `GET /api/v1/sorveglianza/alerts` answers with two lists, visits already
 * overdue and visits due within the window. The dashboard shows them at the
 * top of its "Da fare" list (`todo-list.tsx`, ordered by
 * `lib/dashboard-todos.ts`) and reads them for its status pill. They used to
 * be two side-by-side cards rendered from this file.
 */

export interface SurveillanceWorkerRow {
  valutazione_id: string;
  azienda_id: string;
  azienda_ragione_sociale: string;
  persona_id: string | null;
  nominativo: string | null;
  postazione: string;
  data_ultima_visita: string | null;
  data_prossima_visita: string;
  periodicita_sorveglianza: "biennale" | "quinquennale" | null;
  eta_50_plus: boolean;
  days_until_due: number;
}

export interface SurveillanceAlertsResponse {
  in_scadenza: SurveillanceWorkerRow[];
  scadute: SurveillanceWorkerRow[];
  as_of: string;
  window_days: number;
}

export interface SurveillanceAlertsData {
  data: SurveillanceAlertsResponse | null;
  loading: boolean;
  error: string | null;
}

/**
 * One request for both lists. The dashboard owns the call so the status pill
 * in its header and the list below read the same answer.
 */
export function useSurveillanceAlerts(): SurveillanceAlertsData {
  const { apiFetch, isAuthenticated } = useApi();
  const [data, setData] = useState<SurveillanceAlertsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    apiFetch<SurveillanceAlertsResponse>("/api/v1/sorveglianza/alerts")
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message || "Errore caricamento sorveglianza");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, isAuthenticated]);

  return { data, loading, error };
}
