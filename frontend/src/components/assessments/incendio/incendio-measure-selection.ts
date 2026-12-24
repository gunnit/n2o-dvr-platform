/**
 * Rischio incendio: the measures an assessor selected, across a change of
 * level.
 *
 * The recommended measures are one list per level (`app/data/fire_measures.py`
 * on the server) and the lists share nothing. A selection is saved as the text
 * of each selected measure, so a selection made at "Basso" names no measure of
 * "Alto": after the scores moved the area to another level, the checklist
 * showed the new level's measures unticked beside the old level's, still
 * ticked, and the allegato printed the old ones under the new level's heading.
 *
 * An untouched checklist (`null`) is not affected: it is saved as "not
 * configured" and both the screen and the allegato read it as every measure of
 * the level the area has at that moment.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */
import type { FireLevel } from "./incendio-areas.ts";

/** The recommended measures of every level, as the server lists them. */
export type MeasuresByLevel = Readonly<Record<FireLevel, readonly string[]>>;

export const FIRE_LEVELS: readonly FireLevel[] = ["Basso", "Medio", "Alto"];

/** A saved selection is one measure per line. */
export function measureLines(value: string | null): string[] {
  return (value ?? "")
    .split("\n")
    .map((measure) => measure.trim())
    .filter(Boolean);
}

function recommendedSomewhere(measure: string, byLevel: MeasuresByLevel): boolean {
  return FIRE_LEVELS.some((level) => byLevel[level].includes(measure));
}

/**
 * Selected measures that belong to another level: recommended there, not at
 * `livello`. The assessor's own measures are never among them.
 */
export function staleMeasures(
  value: string | null,
  livello: FireLevel,
  byLevel: MeasuresByLevel,
): string[] {
  if (value === null) return [];
  const here = byLevel[livello];
  return measureLines(value).filter(
    (measure) => !here.includes(measure) && recommendedSomewhere(measure, byLevel),
  );
}

/**
 * The selection once the area is at `livello`: every measure recommended for
 * that level, followed by the assessor's own measures. The recommended
 * measures of the other levels are dropped, and so are the ticks removed at
 * the earlier level, which were about measures that no longer apply.
 *
 * It is a starting point the assessor reviews, the same one an untouched
 * checklist gives. `null` stays `null`.
 */
export function selectionForLevel(
  value: string | null,
  livello: FireLevel,
  byLevel: MeasuresByLevel,
): string | null {
  if (value === null) return null;
  const own = measureLines(value).filter(
    (measure) => !recommendedSomewhere(measure, byLevel),
  );
  return Array.from(new Set([...byLevel[livello], ...own])).join("\n");
}
