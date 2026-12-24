/**
 * Sopralluogo: the "DVR simili nel tuo settore" banner stays closed for a
 * company once the assessor has dismissed it. The choice lives in the browser.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */

export function sectorBannerKey(aziendaId: string): string {
  return `n2o:sector-banner-dismissed:${aziendaId}`;
}

/** `false` without storage, or with one that refuses to be read. */
export function sectorBannerDismissed(
  storage: Pick<Storage, "getItem"> | null,
  aziendaId: string,
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(sectorBannerKey(aziendaId)) === "1";
  } catch {
    return false;
  }
}
