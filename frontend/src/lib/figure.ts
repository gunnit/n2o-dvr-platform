/**
 * One number in a figure strip (`components/ui/figure-strip.tsx`): the row of
 * unboxed figures under a page header. Kept apart from the component so the
 * modules that work the figures out stay free of React and can be unit-tested.
 */
export interface Figure {
  id: string;
  label: string;
  /** Already formatted: "12", "1.240", "58%". */
  value: string;
  /** One short line under the value. */
  hint?: string;
  /** Colours the value. Only for a figure the operator has to act on. */
  tone?: "danger";
}
