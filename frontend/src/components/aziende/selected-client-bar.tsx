import Link from "next/link";
import { Building2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { clientCity, type ClientRow } from "@/lib/clients-table";

/**
 * "You are working on this client", on the screens that work on one client at
 * a time (Valutazioni, Documenti). It stands where a dropdown of every client
 * used to: the client is picked from the clients table, and this bar is what
 * is left once one is chosen.
 */
export function SelectedClientBar({
  client,
  onChange,
}: {
  client: ClientRow;
  /** Omit when there is nothing to change to: a tenant with one client. */
  onChange?: () => void;
}) {
  const facts = [clientCity(client), client.codice_ateco].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-border bg-white px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <Building2
          aria-hidden
          className="h-4 w-4 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
        />
        <p className="min-w-0 text-sm">
          <span className="sr-only">Azienda selezionata: </span>
          <Link
            href={`/aziende/${client.id}`}
            className="inline-flex min-h-6 items-center font-medium text-foreground hover:text-primary"
          >
            {client.ragione_sociale}
          </Link>
          {facts.length > 0 && (
            <span className="tnum text-muted-foreground">
              {" · "}
              {facts.join(" · ")}
            </span>
          )}
        </p>
      </div>
      {onChange && (
        <Button type="button" variant="outline" onClick={onChange}>
          Cambia azienda
        </Button>
      )}
    </div>
  );
}
