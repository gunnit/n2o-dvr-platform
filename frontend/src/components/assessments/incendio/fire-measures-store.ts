/**
 * Rischio incendio: the recommended measures of the three levels, loaded once
 * for the whole screen.
 *
 * Each area used to ask the server for the list of its own level and to ask
 * again whenever its level changed. A change of level then showed a selection
 * made of another level's measures, and no area could tell, because it knew
 * one list only (see `incendio-measure-selection.ts`). With the three lists in
 * one place every area reads the same catalogue, a change of level needs no
 * request, and a selection can be checked against all of them.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 * `use-fire-measures.ts` binds it to the screen.
 */
import type { FireLevel } from "./incendio-areas.ts";
import { FIRE_LEVELS, type MeasuresByLevel } from "./incendio-measure-selection.ts";

export interface FireMeasuresSnapshot {
  /** The three lists, or `null` until they have all arrived. */
  byLevel: MeasuresByLevel | null;
  /** Why the last request failed, in words the assessor can read. */
  error: string | null;
}

export interface FireMeasuresStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => FireMeasuresSnapshot;
  /**
   * Loads the lists unless they are loaded or on their way. Never rejects: a
   * failure lands in the snapshot, and the next call tries again.
   */
  load: () => Promise<void>;
}

const GENERIC_ERROR = "Impossibile caricare le misure consigliate";

export function createFireMeasuresStore(
  fetchLevel: (livello: FireLevel) => Promise<readonly string[]>,
): FireMeasuresStore {
  let snapshot: FireMeasuresSnapshot = { byLevel: null, error: null };
  let pending: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: FireMeasuresSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const load = (): Promise<void> => {
    if (snapshot.byLevel) return Promise.resolve();
    if (pending) return pending;
    // A retry: the screen goes back to "loading" instead of showing the old
    // failure next to a request that may well succeed.
    if (snapshot.error) publish({ byLevel: null, error: null });
    pending = Promise.all(
      FIRE_LEVELS.map(async (livello) => [livello, await fetchLevel(livello)] as const),
    )
      .then(
        (lists) =>
          publish({
            byLevel: Object.fromEntries(lists) as MeasuresByLevel,
            error: null,
          }),
        (err: unknown) =>
          publish({
            byLevel: null,
            error: err instanceof Error ? err.message : GENERIC_ERROR,
          }),
      )
      .finally(() => {
        pending = null;
      });
    return pending;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    load,
  };
}
