/**
 * Keyboard for a radio group over a numeric scale (1-2-3 of the rischio
 * incendio, 1-2-3-4 of P and D): arrows move by one and stop at the ends,
 * Home and End jump. Null for any key the group does not handle, so the
 * caller leaves the event alone.
 *
 * The ends do not wrap: on a scale, "one more than the maximum" is not the
 * minimum.
 */
export function nextChoice(
  current: number,
  key: string,
  min: number,
  max: number,
): number | null {
  const value = Math.min(Math.max(current, min), max);
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(value + 1, max);
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(value - 1, min);
    case "Home":
      return min;
    case "End":
      return max;
    default:
      return null;
  }
}
