/**
 * What the Rischio Biologico screen needs before it opens and before it saves.
 *
 * Saving overwrites the whole saved row: agenti, DPI and level. So the screen
 * must not open on rows it could not read (it would fill in the sector's
 * standard lists, keep them as the browser's draft, and the next save would
 * replace the operator's own), and must not save a score worked out without
 * the checklist (always "BASSO").
 */
import type { Azienda } from "@/types";
import type { BiologicoSaved, Settore } from "./biologico-form";

interface SavedRow {
  settore: string;
  livello_rischio: string | null;
  created_at: string;
  agenti_identificati?: BiologicoSaved["agenti"];
  dpi_richiesti?: { descrizione?: string }[];
}

export interface BiologicoSummary {
  settore: string;
  livello: string | null;
  updated_at: string;
}

export interface BiologicoLoaded {
  azienda: Azienda;
  summary: BiologicoSummary[];
  /** Saved agenti/DPI per settore, so the form reopens with what was saved. */
  extras: Partial<Record<Settore, BiologicoSaved>>;
}

/** Rejects when either read fails: a failed read is never "nothing saved". */
export async function loadBiologico(
  aziendaId: string,
  get: <T>(path: string) => Promise<T>,
): Promise<BiologicoLoaded> {
  const [azienda, rows] = await Promise.all([
    get<Azienda>(`/api/v1/aziende/${aziendaId}`),
    get<SavedRow[]>(`/api/v1/aziende/${aziendaId}/biologico-valutazioni`),
  ]);
  return {
    azienda,
    summary: rows.map((r) => ({
      settore: r.settore,
      livello: r.livello_rischio,
      updated_at: r.created_at,
    })),
    extras: Object.fromEntries(
      rows.map((r) => [
        r.settore,
        {
          agenti: r.agenti_identificati ?? [],
          dpi: (r.dpi_richiesti ?? [])
            .map((d) => d.descrizione ?? "")
            .filter(Boolean),
        },
      ]),
    ),
  };
}

/**
 * Whether the score on screen can be saved. `agenti` and `dpi` are undefined
 * until they are filled in; an empty list is the operator's choice.
 */
export function biologicoReady(state: {
  loading: boolean;
  /** The checklist request failed. */
  failed: boolean;
  itemCount: number;
  agenti: unknown[] | undefined;
  dpi: unknown[] | undefined;
}): boolean {
  return (
    !state.loading &&
    !state.failed &&
    state.itemCount > 0 &&
    state.agenti !== undefined &&
    state.dpi !== undefined
  );
}
