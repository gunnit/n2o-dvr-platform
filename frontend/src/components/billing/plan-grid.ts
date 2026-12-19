/**
 * Layout rule shared by the two plan grids on Abbonamento (the live PayPal
 * grid and the static price list).
 *
 * Plans sit in three columns from `xl`. Four consultant plans left
 * Enterprise alone on a second row beside two empty columns; the plan that
 * would sit alone becomes a full-width band under the others instead.
 */
export function isBandPlan(index: number, count: number): boolean {
  return count > 3 && count % 3 === 1 && index === count - 1;
}

/** Classes for the card, its heading block, its feature list and its button
 *  when the plan is the band. They apply from `xl` only: below it the grid
 *  has one or two columns and no plan sits alone beside an empty column pair. */
export const BAND = {
  card: "xl:col-span-3 xl:flex-row xl:items-center xl:gap-8",
  head: "xl:w-64 xl:shrink-0",
  list: "xl:mt-0 xl:grid xl:grid-cols-2 xl:content-center xl:gap-x-8 xl:gap-y-1.5 xl:space-y-0",
  action: "xl:mt-0 xl:w-auto xl:shrink-0",
} as const;
