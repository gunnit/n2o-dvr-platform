/**
 * MMC: the weight constant (CP) proposed for a worker from sex and age.
 *
 * The reference is the server's `/calculate/niosh-cp` (NIOSH, ISO 11228-1).
 * The same table is here so the screen has a value at once, for the worker it
 * is showing, and not the one left over from the previous sex or age while
 * the request is on its way.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */

export interface NioshCp {
  /** Weight constant in kg. */
  cp: number;
  /** Age band, as the server names it. */
  fascia: string;
}

/** The server's answer, with the worker it was asked for. */
export interface ServerNioshCp extends NioshCp {
  sesso: string;
  eta: number;
}

/** `null` when the worker is incomplete or under 15: nothing to propose. */
export function localNioshCp(
  sesso: string | undefined,
  eta: number | undefined,
): NioshCp | null {
  if (!sesso || !eta || Number.isNaN(eta) || eta < 15) return null;
  const fascia = eta <= 17 ? "giovane" : eta <= 45 ? "adulto" : "anziano";
  const adult = fascia === "adulto";
  const cp = sesso === "M" ? (adult ? 25 : 20) : adult ? 20 : 15;
  return { cp, fascia };
}

/**
 * The proposal to show: the server's answer once it is about this same
 * worker, the local table until then.
 */
export function resolveAutoCp(
  local: NioshCp | null,
  server: ServerNioshCp | null,
  sesso: string | undefined,
  eta: number | undefined,
): NioshCp | null {
  if (!local) return null;
  if (server && server.sesso === sesso && server.eta === eta) {
    return { cp: server.cp, fascia: server.fascia };
  }
  return local;
}
