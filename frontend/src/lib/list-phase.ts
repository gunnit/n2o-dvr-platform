/**
 * What a screen that lists the tenant's clients shows.
 *
 * A list that could not be loaded is an error, never "Nessuna azienda
 * registrata": that empty state comes with an "add the first one" button, and
 * a consultant with no signal on site would be told their clients are gone
 * and invited to create a duplicate.
 */
export type ListPhase = "loading" | "error" | "empty" | "ready";

export function listPhase(state: {
  loading: boolean;
  /** The last request failed. */
  failed: boolean;
  /** Rows on screen. */
  count: number;
}): ListPhase {
  if (state.loading) return "loading";
  if (state.count > 0) return "ready";
  return state.failed ? "error" : "empty";
}
