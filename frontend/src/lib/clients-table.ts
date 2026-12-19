/**
 * Rules of the clients table: the one list shared by Aziende, Sopralluoghi,
 * the dashboard and the client pickers of Valutazioni and Documenti.
 *
 * Each of those screens used to carry its own copy of the search, the status
 * chips and (the dashboard) a progress figure, and they had drifted: Aziende
 * searched the VAT number and Sopralluoghi did not, the dashboard had three
 * chips of its own. The markup is in `components/aziende/clients-table.tsx`.
 *
 * No React and no `@/` value imports here: the unit tests load this file
 * directly.
 */
import { parseApiDate } from "./ui/api-date.ts";
import {
  SURVEY_STEPS,
  statusBucketFor,
  surveyStatusKey,
  surveyStep,
  type SurveyStatusBucket,
  type SurveyStatusKey,
} from "./ui/status-map.ts";

/** The fields of an Azienda the table reads. */
export interface ClientRow {
  id: string;
  ragione_sociale: string;
  partita_iva?: string | null;
  codice_ateco?: string | null;
  sede_operativa_citta?: string | null;
  sede_legale_citta?: string | null;
  survey_status?: string | null;
  updated_at?: string | null;
}

export type ClientSortKey =
  | "azienda"
  | "citta"
  | "ateco"
  | "stato"
  | "avanzamento"
  | "aggiornamento";

export interface ClientSort {
  key: ClientSortKey;
  dir: "asc" | "desc";
}

/** What the operator touched last is what they are most likely back for. */
export const DEFAULT_CLIENT_SORT: ClientSort = {
  key: "aggiornamento",
  dir: "desc",
};

export function clientCity(row: ClientRow): string | null {
  const city = (row.sede_operativa_citta ?? "").trim() ||
    (row.sede_legale_citta ?? "").trim();
  return city || null;
}

/**
 * How far the DVR is, as a percentage of the bar in the table.
 *
 * It is read off the survey status, not measured: the list endpoint carries
 * nothing finer. The scale is sevenths of the wizard, as on the old
 * dashboard: a draft has its company data (step 1 of 7), "in progress" with
 * no step known sits in the middle. A status that names its step ("step_N")
 * shows that step, and stays short of the reopened and delivered values. An
 * unknown status counts as a draft, which is also the badge it gets.
 */
const PROGRESS: Record<SurveyStatusKey, number> = {
  draft: 14,
  in_progress: 58,
  in_revisione: 92,
  completed: 100,
  firmato: 100,
};
const LAST_STEP_PROGRESS = 90;

export function dvrProgress(status: string | null | undefined): number {
  const step = surveyStep(status);
  if (step !== null) {
    return Math.min(
      Math.round((step / SURVEY_STEPS) * 100),
      LAST_STEP_PROGRESS,
    );
  }
  return PROGRESS[surveyStatusKey(status)];
}

// --- search and chips --------------------------------------------------------

/** Lower case, accents off: "Società" is found by "societa". */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function haystack(row: ClientRow): string {
  return fold(
    [
      row.ragione_sociale,
      row.partita_iva,
      row.codice_ateco,
      row.sede_operativa_citta,
      row.sede_legale_citta,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export function filterClients<T extends ClientRow>(
  rows: readonly T[],
  query: string,
  bucket: SurveyStatusBucket,
): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (bucket !== "all" && statusBucketFor(row.survey_status) !== bucket) {
      return false;
    }
    if (words.length === 0) return true;
    const text = haystack(row);
    return words.every((w) => text.includes(w));
  });
}

export function bucketCounts(
  rows: readonly ClientRow[],
): Record<SurveyStatusBucket, number> {
  const counts: Record<SurveyStatusBucket, number> = {
    all: rows.length,
    draft: 0,
    in_progress: 0,
    in_revisione: 0,
    completed: 0,
  };
  for (const row of rows) counts[statusBucketFor(row.survey_status)] += 1;
  return counts;
}

// --- sorting -----------------------------------------------------------------

const collator = new Intl.Collator("it", { sensitivity: "base", numeric: true });

/** The value a column sorts on; null means "nothing to sort on, goes last". */
function sortValue(row: ClientRow, key: ClientSortKey): string | number | null {
  switch (key) {
    case "azienda":
      return row.ragione_sociale;
    case "citta":
      return clientCity(row);
    case "ateco":
      return (row.codice_ateco ?? "").trim() || null;
    case "stato":
    case "avanzamento":
      return dvrProgress(row.survey_status);
    case "aggiornamento":
      return parseApiDate(row.updated_at)?.getTime() ?? null;
  }
}

export function sortClients<T extends ClientRow>(
  rows: readonly T[],
  sort: ClientSort,
): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    // Rows with no value sink to the bottom in both directions: reversing a
    // column should not lead with a screenful of blanks.
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const cmp =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : collator.compare(String(va), String(vb));
      if (cmp !== 0) return sign * cmp;
    }
    // Ties read A to Z whichever way the column goes.
    return (
      collator.compare(a.ragione_sociale, b.ragione_sociale) ||
      a.id.localeCompare(b.id)
    );
  });
}

/** Columns whose natural first click is "biggest or latest first". */
const DESC_FIRST: ReadonlySet<ClientSortKey> = new Set([
  "avanzamento",
  "aggiornamento",
]);

export function nextClientSort(
  current: ClientSort,
  key: ClientSortKey,
): ClientSort {
  if (current.key === key) {
    return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  return { key, dir: DESC_FIRST.has(key) ? "desc" : "asc" };
}

export function ariaSortFor(
  sort: ClientSort,
  key: ClientSortKey,
): "ascending" | "descending" | "none" {
  if (sort.key !== key) return "none";
  return sort.dir === "asc" ? "ascending" : "descending";
}
