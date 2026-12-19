import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";

/**
 * Stands where a list would be when its request failed.
 *
 * It replaces the empty state, it does not sit above it: "you have no
 * clients" and "we could not read your clients" must never be on screen
 * together (see `lib/list-phase.ts`).
 */
export function LoadError({
  what,
  onRetry,
}: {
  /** What could not be loaded, with its article: "l'elenco delle aziende". */
  what: string;
  onRetry: () => void;
}) {
  return (
    <Callout
      tone="danger"
      role="alert"
      title={`Non è stato possibile caricare ${what}.`}
      action={
        <Button variant="outline" onClick={onRetry}>
          Riprova
        </Button>
      }
    >
      Controlla la connessione e riprova: i dati salvati non sono andati persi.
    </Callout>
  );
}
