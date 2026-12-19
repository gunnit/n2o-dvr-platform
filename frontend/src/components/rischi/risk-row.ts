/**
 * Small rules of a row of the Valutazione rischi, kept out of the editor so
 * they can be tested. The index itself (I = 2*D + P, 3 to 12) is computed by
 * the editor and the API; this only places it.
 */

/** Probabilità and Danno are both scored 1 to 4. */
export const PD_VALUES = [1, 2, 3, 4] as const;

const INDICE_MIN = 3;
const INDICE_MAX = 12;

/** How much of its track the index bar fills, 0 to 100. */
export function indiceBarPercent(indice: number): number {
  if (!Number.isFinite(indice)) return 0;
  const share = (indice - INDICE_MIN) / (INDICE_MAX - INDICE_MIN);
  return Math.round(Math.min(Math.max(share, 0), 1) * 100);
}

/** Accessible names: every row has the same three controls. */
export function riskRowLabels(categoria: string): {
  applicabile: string;
  probabilita: string;
  danno: string;
} {
  return {
    applicabile: `Applicabile: ${categoria}`,
    probabilita: `Probabilità: ${categoria}`,
    danno: `Danno: ${categoria}`,
  };
}
