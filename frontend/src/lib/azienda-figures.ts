/**
 * The six figures under the client page header.
 *
 * They used to be six boxed tiles at the top of the Panoramica tab, repeated
 * lower down in a "Composizione operativa" panel. One strip, on every tab,
 * replaces both.
 *
 * No React and no `@/` imports here: the unit tests load this file directly.
 */
import type { Figure } from "./figure.ts";

export interface ClientFiguresInput {
  persone: number;
  ambienti: number;
  attrezzature: number;
  /** Every risk row of the client, applicable or not. */
  rischi: readonly { applicabile: boolean; livello_rischio?: string | null }[];
  documenti: number;
  dipendentiDichiarati: number | null | undefined;
  metraturaTotale: number | null | undefined;
}

const CRITICAL = new Set(["GRAVE", "GRAVISSIMO"]);

export function clientFigures(input: ClientFiguresInput): Figure[] {
  const applicable = input.rischi.filter((r) => r.applicabile);
  const critical = applicable.filter((r) =>
    CRITICAL.has(r.livello_rischio ?? ""),
  ).length;
  const share =
    applicable.length > 0 ? Math.round((critical / applicable.length) * 100) : 0;

  return [
    {
      id: "persone",
      label: "Persone",
      value: String(input.persone),
      hint:
        input.dipendentiDichiarati != null
          ? `${input.dipendentiDichiarati} dichiarati`
          : undefined,
    },
    {
      id: "ambienti",
      label: "Ambienti",
      value: String(input.ambienti),
      hint:
        input.metraturaTotale != null
          ? `${input.metraturaTotale} mq totali`
          : undefined,
    },
    {
      id: "attrezzature",
      label: "Attrezzature",
      value: String(input.attrezzature),
    },
    {
      id: "rischi",
      label: "Rischi applicabili",
      value: String(applicable.length),
      hint:
        input.rischi.length > 0
          ? `su ${input.rischi.length} valutati`
          : undefined,
    },
    {
      id: "critici",
      label: "Rischi critici",
      value: String(critical),
      hint:
        critical > 0
          ? `${share}% dei rischi applicabili`
          : "Nessun rischio elevato",
      tone: critical > 0 ? "danger" : undefined,
    },
    {
      id: "documenti",
      label: "Documenti generati",
      value: String(input.documenti),
    },
  ];
}
