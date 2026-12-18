/**
 * Rischio incendio: the areas fold to rows and one is open at a time.
 *
 * What a folded row says, which area is open after an action, how the arrow
 * keys move a score, and the wording around the save. No React and no `@/`
 * imports here: the unit tests load this file directly.
 */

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
}

export function areaRowView({
  index,
  nome,
  livello,
  totale,
  valid,
}: AreaRowInput): AreaRowView {
  const name = nome.trim() || null;
  let issue: string | null = null;
  if (name === null) issue = "Manca il nome";
  else if (!valid) issue = "Da correggere";
  else if (livello === null) issue = "Punteggi incompleti";
  return {
    ordinal: `Area ${index + 1}`,
    name,
    level: livello === null ? null : `${livello} · ${totale}/9`,
    issue,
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

/**
 * Keyboard for the 1-2-3 radio group: arrows move by one and stop at the
 * ends, Home and End jump. Null for any key the group does not handle.
 */
export function nextScore(current: number, key: string): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(current + 1, MAX_SCORE);
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(current - 1, MIN_SCORE);
    case "Home":
      return MIN_SCORE;
    case "End":
      return MAX_SCORE;
    default:
      return null;
  }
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
