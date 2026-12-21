import type { Figure } from "@/lib/figure";
import { cn } from "@/lib/utils";

/**
 * A row of figures under a page header: no boxes, no icons, a hairline above
 * and below (DESIGN.md §4, "Figures"). Four on the dashboard, six on a client
 * page. Below `lg` the figures wrap into a plain grid; from `lg` they sit on
 * one line with a hairline between them.
 *
 * A description list, so a screen reader reads "Persone, 12" and not two
 * unrelated strings.
 */
const COLUMNS = {
  4: "grid-cols-2 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
} as const;

export function FigureStrip({
  figures,
  columns,
  label,
  className,
}: {
  figures: readonly Figure[];
  columns: keyof typeof COLUMNS;
  /** What the strip sums up, for assistive tech ("Riepilogo azienda"). */
  label: string;
  className?: string;
}) {
  return (
    // The name goes on a group around the list: a bare <dl> has no role that
    // assistive tech is required to announce a label for.
    <div role="group" aria-label={label} className={className}>
      <dl
        className={cn(
          "grid gap-x-6 gap-y-4 border-y border-border py-4",
          COLUMNS[columns],
        )}
      >
        {figures.map((figure) => (
          <div
            key={figure.id}
            className="flex min-w-0 flex-col gap-1 lg:border-l lg:border-border lg:pl-6 lg:first:border-l-0 lg:first:pl-0"
          >
            <dt className="text-13 text-muted-foreground">{figure.label}</dt>
            <dd
              className={cn(
                "tnum text-figure font-semibold",
                figure.tone === "danger"
                  ? "text-destructive"
                  : "text-foreground",
              )}
            >
              {figure.value}
            </dd>
            {figure.hint && (
              <dd className="text-13 text-muted-foreground">{figure.hint}</dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
