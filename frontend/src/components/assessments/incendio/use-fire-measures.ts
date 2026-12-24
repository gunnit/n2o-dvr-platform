"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { FireLevel } from "./incendio-areas";
import {
  createFireMeasuresStore,
  type FireMeasuresSnapshot,
} from "./fire-measures-store";

const apiUrl =
  (typeof process !== "undefined" &&
    (process.env.NEXT_PUBLIC_API_URL as string | undefined)) ||
  "http://localhost:8000";

async function fetchLevel(livello: FireLevel): Promise<string[]> {
  const res = await fetch(
    `${apiUrl}/api/v1/calculate/fire-measures?livello=${encodeURIComponent(livello)}`,
  );
  if (!res.ok) throw new Error(`Errore ${res.status}`);
  const data = (await res.json()) as { misure: string[] };
  return data.misure;
}

// One store for the page: the lists are reference data, the same for every
// area and every company. It is only ever loaded from an effect, so it stays
// empty on the server.
const store = createFireMeasuresStore(fetchLevel);
const NOT_LOADED: FireMeasuresSnapshot = { byLevel: null, error: null };

export interface FireMeasuresCatalogue extends FireMeasuresSnapshot {
  /** No lists yet and no failure: the request is on its way. */
  loading: boolean;
  /** Asks again after a failure. */
  retry: () => void;
}

const retry = () => {
  void store.load();
};

/** The recommended measures of the three levels, shared by every area. */
export function useFireMeasures(): FireMeasuresCatalogue {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => NOT_LOADED,
  );
  useEffect(() => {
    void store.load();
  }, []);
  return {
    ...snapshot,
    loading: snapshot.byLevel === null && snapshot.error === null,
    retry,
  };
}
