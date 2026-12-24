/**
 * Stress lavoro-correlato: the checklist answers kept in the browser while
 * the assessor fills them in, one draft per company and per mansione
 * (feedback #17).
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */

/** The part of `window.localStorage` a draft needs. */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A `null` mansione is the "Generale" tab. */
export function stressDraftKey(
  aziendaId: string,
  mansione: string | null | undefined,
): string {
  return `stress-draft-${aziendaId}-${mansione ?? "__generale__"}`;
}

/**
 * The draft of a company's mansione, `{}` when there is none or it cannot be
 * read.
 *
 * Before drafts were per mansione there was one per company
 * (`stress-draft-{aziendaId}`): the first time "Generale" is opened it takes
 * that draft over, under its own key. Reading again afterwards finds it there,
 * so a second read gives the same answers.
 */
export function loadStressDraft<T extends object>(
  storage: DraftStorage | null,
  aziendaId: string,
  mansione: string | null | undefined,
): T {
  if (!storage) return {} as T;
  try {
    const key = stressDraftKey(aziendaId, mansione);
    let raw = storage.getItem(key);
    if (!raw && mansione == null) {
      const legacyKey = `stress-draft-${aziendaId}`;
      const legacyRaw = storage.getItem(legacyKey);
      if (legacyRaw) {
        raw = legacyRaw;
        storage.setItem(key, legacyRaw);
        storage.removeItem(legacyKey);
      }
    }
    if (!raw) return {} as T;
    return ((JSON.parse(raw) as T | null) ?? {}) as T;
  } catch {
    return {} as T;
  }
}
