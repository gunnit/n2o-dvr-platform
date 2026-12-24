/**
 * The dashboard's "Da fare" list and its four figures.
 *
 * The page used to answer "what needs me today?" in three places: two side by
 * side cards for health-surveillance visits, a "Da fare oggi" panel for open
 * surveys in the side column, and a status pill. This module merges the first
 * two into one ordered list; the pill keeps its own rule in
 * `dashboard-status.ts`.
 *
 * No React and no `@/` value imports here: the unit tests load this file
 * directly.
 */
import type { Figure } from "./figure.ts";
import { parseApiDate } from "./ui/api-date.ts";
import {
  SURVEY_STEPS,
  statusBucketFor,
  surveyStatusKey,
  surveyStep,
  type SurveyStatusKey,
} from "./ui/status-map.ts";

/** A row of `GET /api/v1/sorveglianza/alerts`, as far as the list needs it. */
export interface VisitAlert {
  valutazione_id: string;
  azienda_id: string;
  azienda_ragione_sociale: string;
  nominativo: string | null;
  postazione: string;
  data_prossima_visita: string;
  eta_50_plus: boolean;
  days_until_due: number;
}

export interface TodoClient {
  id: string;
  ragione_sociale: string;
  survey_status?: string | null;
  updated_at?: string | null;
}

export type TodoKind =
  | "visit-overdue"
  | "visit-due"
  | "survey-open"
  | "survey-draft";

export interface TodoItem {
  id: string;
  kind: TodoKind;
  tone: "danger" | "warning" | "info" | "neutral";
  /** What it is: "Visita VDT scaduta". */
  label: string;
  /** Who or what it is about: the worker, the workstation or the client. */
  subject: string;
  /** Extra context for a visit; empty when there is none. */
  detail: string;
  aziendaId: string;
  aziendaName: string;
  /** "scaduta da 17 giorni", "tra 20 giorni"; empty for a survey. */
  when: string;
  /** The visit's date (ISO); null for a survey. */
  date: string | null;
  href: string;
}

export function describeVisitDelta(days: number): string {
  if (days === 0) return "oggi";
  if (days === 1) return "domani";
  if (days < 0) {
    const n = Math.abs(days);
    return `scaduta da ${n} ${n === 1 ? "giorno" : "giorni"}`;
  }
  return `tra ${days} giorni`;
}

/**
 * "2026-12-01" as "01/12/2026". The API sends a calendar date; it is read as
 * written rather than through `Date`, which would shift it by the time zone.
 */
export function formatVisitDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

function visitItem(row: VisitAlert, overdue: boolean): TodoItem {
  const named = row.nominativo !== null && row.nominativo.trim() !== "";
  const detail = named
    ? `Postazione: ${row.postazione}`
    : "";
  const over50 = row.eta_50_plus ? "over 50 (biennale)" : "";
  return {
    id: `visit-${row.valutazione_id}`,
    kind: overdue ? "visit-overdue" : "visit-due",
    tone: overdue ? "danger" : "warning",
    label: overdue ? "Visita VDT scaduta" : "Visita VDT in scadenza",
    subject: named ? (row.nominativo as string) : row.postazione,
    detail: [detail, over50].filter(Boolean).join(" · "),
    aziendaId: row.azienda_id,
    aziendaName: row.azienda_ragione_sociale,
    when: describeVisitDelta(row.days_until_due),
    date: row.data_prossima_visita,
    href: `/aziende/${row.azienda_id}`,
  };
}

/**
 * Surveys the operator still has to close. A draft may already hold data: the
 * app changes the status only when the survey is delivered, so a draft is
 * "to complete", never "to start". Delivered and signed surveys are not work.
 */
const SURVEY_LABEL: Partial<
  Record<SurveyStatusKey, { kind: TodoKind; label: string }>
> = {
  in_progress: { kind: "survey-open", label: "Sopralluogo in corso" },
  in_revisione: { kind: "survey-open", label: "Sopralluogo in revisione" },
  draft: { kind: "survey-draft", label: "Sopralluogo da completare" },
};

const surveyLabel = (c: TodoClient) =>
  SURVEY_LABEL[surveyStatusKey(c.survey_status)];

/** "Passo 3 di 7" when the status names the furthest step saved. */
function surveyStepLabel(status: string | null | undefined): string {
  const step = surveyStep(status);
  return step === null ? "" : `Passo ${step} di ${SURVEY_STEPS}`;
}

const byLastUpdate = (a: TodoClient, b: TodoClient) =>
  (parseApiDate(b.updated_at)?.getTime() ?? 0) -
  (parseApiDate(a.updated_at)?.getTime() ?? 0);

/**
 * Everything waiting on the operator, most pressing first: visits already
 * overdue (the latest first), visits coming due (the soonest first), surveys
 * under way or reopened, then surveys never started.
 */
export function dashboardTodos({
  overdue,
  dueSoon,
  clients,
}: {
  overdue: readonly VisitAlert[];
  dueSoon: readonly VisitAlert[];
  clients: readonly TodoClient[];
}): TodoItem[] {
  const byDue = (a: VisitAlert, b: VisitAlert) =>
    a.days_until_due - b.days_until_due;

  const surveys = (kind: TodoKind) =>
    clients
      .filter((c) => surveyLabel(c)?.kind === kind)
      .sort(byLastUpdate)
      .map((c): TodoItem => ({
        id: `survey-${c.id}`,
        kind,
        tone: kind === "survey-open" ? "info" : "neutral",
        label: surveyLabel(c)?.label ?? "",
        subject: c.ragione_sociale,
        detail: surveyStepLabel(c.survey_status),
        aziendaId: c.id,
        aziendaName: c.ragione_sociale,
        when: "",
        date: null,
        href: `/aziende/${c.id}`,
      }));

  return [
    ...[...overdue].sort(byDue).map((row) => visitItem(row, true)),
    ...[...dueSoon].sort(byDue).map((row) => visitItem(row, false)),
    ...surveys("survey-open"),
    ...surveys("survey-draft"),
  ];
}

// --- fold --------------------------------------------------------------------

/** Rows shown before "Mostra tutti". */
export const TODO_FOLD = 5;
/** Drafts shown once the list is unfolded; the rest are one line. */
export const TODO_DRAFTS_UNFOLDED = 10;

/**
 * The rows on screen. Folded, the first five. Unfolded, every visit and
 * every open survey, but only the first ten drafts: every client starts as a
 * draft, so a freshly loaded portfolio would otherwise bury the page.
 */
export function todoWindow(
  items: readonly TodoItem[],
  showAll: boolean,
): { shown: TodoItem[]; foldable: boolean; moreDrafts: number } {
  const foldable = items.length > TODO_FOLD;
  if (!showAll) {
    return { shown: items.slice(0, TODO_FOLD), foldable, moreDrafts: 0 };
  }
  let drafts = 0;
  const shown = items.filter(
    (item) =>
      item.kind !== "survey-draft" || ++drafts <= TODO_DRAFTS_UNFOLDED,
  );
  return { shown, foldable, moreDrafts: items.length - shown.length };
}

// --- figures -----------------------------------------------------------------

export interface DashboardKpis {
  clienti_attivi: number;
  sopralluoghi_in_corso: number;
  sopralluoghi_completati: number;
  bozze: number;
}

export interface PortfolioStats {
  total: number;
  inProgress: number;
  completed: number;
  drafts: number;
}

/**
 * The server's counters when they are in, the client list otherwise.
 * Two counters take the list as their floor, because the server counts
 * something narrower than the label on this screen:
 * - "completed": the server counts a client only once its survey is signed
 *   AND a DVR Master has been generated (`aziende.py`, note B5, on purpose).
 *   This screen has always counted every signed survey ("Completati", "pronti
 *   per i documenti"), and it still does. The two meanings disagree for a
 *   client that is signed and has no document yet: which one "Completati"
 *   should mean is the product owner's call.
 * - "in progress": the server counts surveys saved up to a step ("step_N")
 *   since 24 Dec 2026. An API still on the older count, which left them out,
 *   is why the list stays the floor here too.
 */
export function portfolioStats(
  clients: readonly TodoClient[],
  kpis: DashboardKpis | null,
): PortfolioStats {
  const local = { draft: 0, in_progress: 0, in_revisione: 0, completed: 0 };
  for (const c of clients) local[statusBucketFor(c.survey_status)] += 1;
  return {
    total: kpis?.clienti_attivi ?? clients.length,
    // The list is the floor: it is what the rows on this screen show, and it
    // covers an API deployed before it counted "step_N" as in progress.
    inProgress: Math.max(kpis?.sopralluoghi_in_corso ?? 0, local.in_progress),
    completed: Math.max(kpis?.sopralluoghi_completati ?? 0, local.completed),
    drafts: kpis?.bozze ?? local.draft,
  };
}

export function dashboardFigures(
  stats: PortfolioStats,
  /** The tenant's word for its companies: "Clienti attivi" or "Sedi attive". */
  totalLabel: string,
): Figure[] {
  const hint = (n: number, text: string) => (n > 0 ? text : undefined);
  return [
    { id: "total", label: totalLabel, value: String(stats.total) },
    {
      id: "inProgress",
      label: "Sopralluoghi in corso",
      value: String(stats.inProgress),
      hint: hint(stats.inProgress, "da chiudere"),
    },
    {
      id: "completed",
      label: "Completati",
      value: String(stats.completed),
      hint: hint(stats.completed, "pronti per i documenti"),
    },
    {
      id: "drafts",
      label: "Bozze",
      value: String(stats.drafts),
      hint: hint(stats.drafts, "da completare"),
    },
  ];
}
