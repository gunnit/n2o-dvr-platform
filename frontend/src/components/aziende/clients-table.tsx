"use client";

import { useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, ChevronsUpDown, Search } from "lucide-react";

import { StatusBadge } from "@/components/cards/StatusBadge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DEFAULT_CLIENT_SORT,
  ariaSortFor,
  bucketCounts,
  clientCity,
  dvrProgress,
  filterClients,
  nextClientSort,
  sortClients,
  type ClientRow,
  type ClientSort,
  type ClientSortKey,
} from "@/lib/clients-table";
import { formatRelative } from "@/lib/ui/relative-time";
import { surveyStatusMeta, type SurveyStatusBucket } from "@/lib/ui/status-map";
import { cn } from "@/lib/utils";

/**
 * The clients table: one list for Aziende, Sopralluoghi, the dashboard and the
 * client pickers of Valutazioni and Documenti.
 *
 * A table from `md` up (sortable columns, one line per client), two-line rows
 * below it. The search, the status chips and the sort order are decided in
 * `lib/clients-table.ts`, which is unit-tested; this file is markup.
 *
 * A row either links somewhere (`hrefFor`) or picks the client (`onSelect`).
 * The real control is the client's name: a link or a button, reachable by
 * keyboard. Clicking anywhere else on the row does the same thing for mouse
 * and touch.
 */

const COLUMNS: { key: ClientSortKey; label: string; className?: string }[] = [
  { key: "azienda", label: "Azienda" },
  { key: "citta", label: "Città" },
  { key: "ateco", label: "ATECO" },
  { key: "stato", label: "Stato" },
  { key: "avanzamento", label: "DVR" },
  { key: "aggiornamento", label: "Ultimo aggiornamento" },
];

/** The sort orders offered on a phone, where there are no column headers. */
const PHONE_SORTS: { value: string; label: string; sort: ClientSort }[] = [
  { value: "aggiornamento", label: "Ultimo aggiornamento", sort: { key: "aggiornamento", dir: "desc" } },
  { value: "azienda", label: "Nome, A-Z", sort: { key: "azienda", dir: "asc" } },
  { value: "stato", label: "Stato, dal meno avanzato", sort: { key: "stato", dir: "asc" } },
  { value: "avanzamento", label: "Stato, dal più avanzato", sort: { key: "avanzamento", dir: "desc" } },
  { value: "citta", label: "Città, A-Z", sort: { key: "citta", dir: "asc" } },
];

export type ClientFilter = { id: SurveyStatusBucket; label: string };

/**
 * The chips, in the order of the work, the same on every screen that shows
 * the table. A page passes its own list only to change the wording.
 */
const DEFAULT_FILTERS: ClientFilter[] = [
  { id: "all", label: "Tutte" },
  { id: "draft", label: "Bozze" },
  { id: "in_progress", label: "In corso" },
  { id: "in_revisione", label: "In revisione" },
  { id: "completed", label: "Completate" },
];

export function ClientsTable<T extends ClientRow>({
  clients,
  hrefFor,
  onSelect,
  actionLabel,
  filters = DEFAULT_FILTERS,
  searchPlaceholder = "Cerca azienda, P.IVA, ATECO, città…",
  limit,
  moreHref,
  label = "Elenco aziende",
}: {
  clients: readonly T[];
  /** Where a row leads. Give this or `onSelect`. */
  hrefFor?: (client: T) => string;
  /** Picks the client instead of navigating (Valutazioni, Documenti). */
  onSelect?: (client: T) => void;
  /** Optional last column: what opening the row does ("Continua"). */
  actionLabel?: (client: T) => string;
  filters?: readonly ClientFilter[];
  searchPlaceholder?: string;
  /** Show only the first rows, with a link to the full list. */
  limit?: number;
  moreHref?: string;
  /** Accessible name of the table. */
  label?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [bucket, setBucket] = useState<SurveyStatusBucket>("all");
  const [sort, setSort] = useState<ClientSort>(DEFAULT_CLIENT_SORT);

  const counts = useMemo(() => bucketCounts(clients), [clients]);
  const rows = useMemo(
    () => sortClients(filterClients(clients, query, bucket), sort),
    [clients, query, bucket, sort],
  );
  const shown = limit ? rows.slice(0, limit) : rows;
  const filtering = query.trim() !== "" || bucket !== "all";

  const open = (client: T) => {
    if (onSelect) onSelect(client);
    else if (hrefFor) router.push(hrefFor(client));
  };
  // The name is the control; a click elsewhere on the row is a convenience and
  // must not fire twice when it lands on the name itself.
  const onRowClick = (event: MouseEvent<HTMLElement>, client: T) => {
    if ((event.target as HTMLElement).closest("a, button")) return;
    open(client);
  };

  const nameControl = (client: T, className: string) =>
    onSelect ? (
      <button
        type="button"
        onClick={() => onSelect(client)}
        className={cn("text-left", className)}
      >
        {client.ragione_sociale}
      </button>
    ) : (
      <Link href={hrefFor ? hrefFor(client) : "#"} className={className}>
        {client.ragione_sociale}
      </Link>
    );

  const phoneSort =
    PHONE_SORTS.find(
      (o) => o.sort.key === sort.key && o.sort.dir === sort.dir,
    )?.value ?? "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] max-w-sm flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            strokeWidth={2}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label="Cerca tra le aziende"
            className="h-9 w-full rounded-md border border-border bg-white pl-9 pr-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
          />
        </div>
        <FilterTabs
          tabs={filters.map((f) => ({ ...f, count: counts[f.id] }))}
          value={bucket}
          onChange={setBucket}
        />
        {/* No column headers on a phone, so the sort order gets a control. */}
        <label className="flex w-full items-center gap-2 text-13 text-muted-foreground md:hidden">
          <span className="shrink-0">Ordina per</span>
          <Select
            size="sm"
            value={phoneSort}
            onChange={(e) => {
              const next = PHONE_SORTS.find((o) => o.value === e.target.value);
              if (next) setSort(next.sort);
            }}
          >
            {phoneSort === "" && <option value="">Personalizzato</option>}
            {PHONE_SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="overflow-hidden rounded-md border border-border bg-white">
        {rows.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Nessun risultato"
            body="Nessuna azienda corrisponde alla ricerca o ai filtri attivi."
            className="py-10"
            action={
              filtering ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setBucket("all");
                  }}
                >
                  Azzera ricerca e filtri
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* md and up: the table. */}
            <div className="hidden md:block">
              <Table aria-label={label}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    {COLUMNS.map((col) => {
                      const state = ariaSortFor(sort, col.key);
                      const Icon =
                        state === "ascending"
                          ? ArrowUp
                          : state === "descending"
                            ? ArrowDown
                            : ChevronsUpDown;
                      return (
                        <TableHead
                          key={col.key}
                          aria-sort={state}
                          className="px-0 first:pl-1 last:pr-1"
                        >
                          <button
                            type="button"
                            onClick={() => setSort(nextClientSort(sort, col.key))}
                            className={cn(
                              "inline-flex h-11 w-full items-center gap-1.5 px-3 text-left text-xs font-semibold uppercase tracking-wider transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                              state === "none"
                                ? "text-muted-foreground"
                                : "text-foreground",
                            )}
                          >
                            {col.label}
                            <Icon
                              aria-hidden
                              className={cn(
                                "h-3.5 w-3.5 shrink-0",
                                state === "none" && "opacity-50",
                              )}
                              strokeWidth={2}
                            />
                          </button>
                        </TableHead>
                      );
                    })}
                    {actionLabel && (
                      <TableHead className="text-right">
                        <span className="sr-only">Azione</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((client) => {
                    const meta = surveyStatusMeta(client.survey_status);
                    const progress = dvrProgress(client.survey_status);
                    return (
                      <TableRow
                        key={client.id}
                        onClick={(e) => onRowClick(e, client)}
                        className="cursor-pointer"
                      >
                        {/* The name fills its cell, so the real control is
                            44px tall and not just a 20px line of text. */}
                        <TableCell className="w-[34%] max-w-0 p-0">
                          {nameControl(
                            client,
                            "block w-full truncate px-4 py-3 text-sm font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                          )}
                        </TableCell>
                        <TableCell className="max-w-0 w-[16%] truncate">
                          {clientCity(client) ?? (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell className="tnum">
                          {client.codice_ateco || (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge className={meta.badge}>
                            {meta.label}
                          </StatusBadge>
                        </TableCell>
                        <TableCell>
                          <ProgressCell value={progress} />
                        </TableCell>
                        <TableCell className="tnum text-muted-foreground">
                          {formatRelative(client.updated_at) || "-"}
                        </TableCell>
                        {actionLabel && (
                          <TableCell className="pr-4 text-right">
                            <span className="inline-flex items-center gap-1 text-13 font-medium text-primary">
                              {actionLabel(client)}
                              <ArrowRight
                                aria-hidden
                                className="h-3.5 w-3.5"
                                strokeWidth={2}
                              />
                            </span>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Below md: two lines per client. */}
            <ul aria-label={label} className="divide-y divide-border md:hidden">
              {shown.map((client) => {
                const meta = surveyStatusMeta(client.survey_status);
                const facts = [
                  clientCity(client),
                  client.codice_ateco,
                  formatRelative(client.updated_at),
                ].filter(Boolean);
                return (
                  <li
                    key={client.id}
                    onClick={(e) => onRowClick(e, client)}
                    className="cursor-pointer px-4 py-3 transition-colors hover:bg-muted"
                  >
                    <div className="flex items-start justify-between gap-3">
                      {nameControl(
                        client,
                        "min-w-0 break-words py-0.5 text-sm font-medium text-foreground",
                      )}
                      <StatusBadge className={cn("mt-0.5", meta.badge)}>
                        {meta.label}
                      </StatusBadge>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 text-13 text-muted-foreground">
                      <span className="min-w-0 truncate tnum">
                        {facts.join(" · ") || "Nessun dettaglio"}
                      </span>
                      {actionLabel && (
                        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-primary">
                          {actionLabel(client)}
                          <ArrowRight
                            aria-hidden
                            className="h-3.5 w-3.5"
                            strokeWidth={2}
                          />
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            {limit !== undefined && rows.length > limit && moreHref && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-13 text-muted-foreground">
                <span className="tnum">
                  {limit} di {rows.length}
                </span>
                <Link
                  href={moreHref}
                  className="inline-flex min-h-6 items-center gap-1 font-medium text-primary hover:text-primary-hover"
                >
                  Vedi tutte
                  <ArrowRight aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The DVR column: a short bar and its figure. Navy while the work is open,
 * green once the survey is delivered; never red, an unfinished DVR is not an
 * alarm.
 */
function ProgressCell({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden
        className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
      >
        <span
          className={cn(
            "block h-full rounded-full",
            value >= 100 ? "bg-success" : "bg-primary",
          )}
          style={{ width: `${value}%` }}
        />
      </span>
      <span className="tnum w-9 text-right text-13 text-label">{value}%</span>
    </div>
  );
}
