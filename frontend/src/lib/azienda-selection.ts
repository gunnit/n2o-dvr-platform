/**
 * Which client the picker on Valutazioni and Documenti starts on.
 *
 * `requested` is the `?azienda=` id from the link, when there is one. It only
 * counts if it names a client this tenant can see. A tenant with exactly one
 * client has nothing to pick, so that client is selected for them.
 * Returns "" when the user has to choose.
 */
export function initialAziendaId(
  requested: string | null | undefined,
  aziende: ReadonlyArray<{ id: string }>,
): string {
  if (requested && aziende.some((a) => a.id === requested)) return requested;
  if (aziende.length === 1) return aziende[0].id;
  return "";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The link back to the Valutazioni hub from `pathname`. Every valutazione
 * lives at `/assessments/<kind>/<aziendaId>`, so the hub can reopen on the
 * same client instead of an empty picker.
 */
export function assessmentsHubHref(pathname: string): string {
  const [root, kind, aziendaId] = pathname.split("/").filter(Boolean);
  if (root === "assessments" && kind && aziendaId && UUID.test(aziendaId)) {
    return `/assessments?azienda=${aziendaId}`;
  }
  return "/assessments";
}
