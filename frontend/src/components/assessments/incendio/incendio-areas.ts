/**
 * Rischio incendio: the areas fold to rows and one is open at a time.
 *
 * What a folded row says, which area is open after an action, how the arrow
 * keys move a score, and the wording around the save. No React and no `@/`
 * imports here: the unit tests load this file directly.
 */

import { nextChoice } from "../../../lib/ui/choice-keys.ts";

export type FireLevel = "Basso" | "Medio" | "Alto";

// --- the row -----------------------------------------------------------------

export interface AreaRowInput {
  index: number;
  nome: string;
  /** Null until INF, SI and PI are all set. */
  livello: FireLevel | null;
  totale: number | null;
  /** Whether the area's fields pass the form schema. */
  valid: boolean;
  /**
   * How many selected measures are recommended for another level than the
   * area's own (`staleMeasures`). Unknown counts as none.
   */
  staleMeasures?: number;
}

export interface AreaRowView {
  /** "Area 2": the position, which never changes with the name. */
  ordinal: string;
  /** The area's own name, null while it has none. */
  name: string | null;
  /** "Medio · 6/9", null while the scores are incomplete. */
  level: string | null;
  /** Why this area blocks the save, null when it is in order. */
  issue: string | null;
  /**
   * Something to look at that does not block the save: an area in order
   * whose saved measures belong to another level. Null beside an issue,
   * which comes first.
   */
  note: string | null;
}

export function areaRowView({
  index,
  nome,
  livello,
  totale,
  valid,
  staleMeasures = 0,
}: AreaRowInput): AreaRowView {
  const name = nome.trim() || null;
  // The scores come before `valid`: an area nobody has scored also fails the
  // schema, and "Da correggere" would send the assessor looking for a wrong
  // field that is not there.
  let issue: string | null = null;
  if (name === null) issue = "Manca il nome";
  else if (livello === null) issue = "Punteggi incompleti";
  else if (!valid) issue = "Da correggere";
  return {
    ordinal: `Area ${index + 1}`,
    name,
    level: livello === null ? null : `${livello} · ${totale}/9`,
    issue,
    note: issue === null && staleMeasures > 0 ? "Misure da rivedere" : null,
  };
}

// --- a new area --------------------------------------------------------------

export interface NewAreaValues {
  ambiente_id: null;
  nome: string;
  inf: number | undefined;
  si: number | undefined;
  pi: number | undefined;
  note: string;
  misure_prevenzione: null;
  estintori_presenti: number;
  idranti_presenti: number;
  uscite_emergenza: number;
}

/**
 * What a new area starts from. INF, SI and PI are left unset on purpose:
 * prefilled at 1 the area read "Basso · 3/9" and could be archived without
 * anyone having assessed it (audit of 7 Sep 2026, F6). Until the assessor
 * picks the three scores the row says "Punteggi incompleti" and the save
 * stays closed.
 */
export function newArea(): NewAreaValues {
  return {
    ambiente_id: null,
    nome: "",
    inf: undefined,
    si: undefined,
    pi: undefined,
    note: "",
    misure_prevenzione: null,
    estintori_presenti: 0,
    idranti_presenti: 0,
    uscite_emergenza: 0,
  };
}

// --- which area is open ------------------------------------------------------

/** A single area is shown open; a saved set of several opens as a summary. */
export function initialOpenArea(count: number): number | null {
  return count === 1 ? 0 : null;
}

export function toggleArea(open: number | null, index: number): number | null {
  return open === index ? null : index;
}

/** The areas below a removed one move up by one; follow the open one. */
export function openAfterRemove(
  open: number | null,
  removed: number,
): number | null {
  if (open === null || open === removed) return null;
  return removed < open ? open - 1 : open;
}

// --- the score control -------------------------------------------------------

const MIN_SCORE = 1;
const MAX_SCORE = 3;

/** Keyboard for the 1-2-3 radio group (`lib/ui/choice-keys.ts`). */
export function nextScore(current: number, key: string): number | null {
  return nextChoice(current, key, MIN_SCORE, MAX_SCORE);
}

// --- wording -----------------------------------------------------------------

export function areeLabel(count: number): string {
  return count === 1 ? "1 area" : `${count} aree`;
}

export function archivedLabel(count: number): string {
  if (count === 0) return "Non ancora archiviata";
  return count === 1
    ? "1 area archiviata nel fascicolo"
    : `${count} aree archiviate nel fascicolo`;
}

/** The line beside "Salva valutazione": all in order, or who blocks it. */
export function saveHint(rows: readonly AreaRowView[]): string {
  if (rows.length === 0) {
    return "Aggiungi almeno un'area per salvare la valutazione.";
  }
  const blocking = rows.filter((row) => row.issue !== null);
  if (blocking.length === 0) {
    const subject =
      rows.length === 1
        ? "L'area è compilata"
        : `Tutte le ${rows.length} aree sono compilate`;
    return `${subject}: la valutazione sarà archiviata nel fascicolo del cliente.`;
  }
  const list = blocking
    .map((row) => {
      const name = row.name ? ` «${row.name}»` : "";
      return `${row.ordinal}${name} (${(row.issue as string).toLowerCase()})`;
    })
    .join(", ");
  return `Prima di salvare: ${list}.`;
}

export interface SaveMessage {
  tone: "success" | "warning" | "danger";
  text: string;
}

/**
 * After a save. `staleLeft` counts rows of the previous save whose delete
 * failed: the new rows are in, so nothing is lost, but duplicates may show.
 */
export function savedMessage(count: number, staleLeft: number): SaveMessage {
  if (staleLeft > 0) {
    const stale =
      staleLeft === 1
        ? "1 riga precedente non è stata rimossa"
        : `${staleLeft} righe precedenti non sono state rimosse`;
    return {
      tone: "warning",
      text: `Valutazione salvata (${areeLabel(count)}), ma ${stale}: ricarica la pagina e verifica eventuali duplicati.`,
    };
  }
  return {
    tone: "success",
    text: `Valutazione salvata: ${areeLabel(count)} ${count === 1 ? "archiviata" : "archiviate"}.`,
  };
}

const AZIONE: Record<FireLevel, string> = {
  Basso:
    "Mantenere in efficienza le misure di prevenzione e protezione esistenti, verificare periodicamente estintori, vie di esodo e segnaletica, e aggiornare la formazione antincendio del personale.",
  Medio:
    "Adottare misure aggiuntive di prevenzione e protezione (rilevazione automatica, compartimentazione, controllo sorgenti di innesco), designare e formare gli addetti alla gestione dell'emergenza e aggiornare il piano di emergenza ed evacuazione.",
  Alto: "Attivare immediatamente misure straordinarie di prevenzione e protezione, coinvolgere il professionista antincendio, presentare SCIA ai VV.F. ove dovuta, adottare impianti di rilevazione e spegnimento automatici e garantire formazione di livello 3 agli addetti all'emergenza.",
};

/**
 * What to do at the highest level found. The level itself is on the chip
 * beside it, so the sentence starts at the verb.
 */
export function azioneConsigliata(maxLivello: FireLevel | null): string {
  return maxLivello === null
    ? "Completa i tre parametri di almeno un'area per ottenere l'azione consigliata."
    : AZIONE[maxLivello];
}
