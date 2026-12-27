/**
 * Reasons an operator picks when issuing a DVR; the choice is printed in the
 * DVR's Storico revisioni table. N2O's own list (feedback of 23 Dec 2026).
 * Keep in sync with backend/app/data/dvr_revisioni.py, which validates it.
 */
export const DVR_REVISION_REASONS = [
  "Emissione",
  "Revisione",
  "Revisione - Aggiornamento anagrafica dipendenti",
  "Revisione - Aggiornamento sede legale",
  "Revisione - Aggiornamento sede operativa",
  "Revisione - Cambio medico competente",
  "Revisione - Cambio RSPP",
  "Revisione - Aggiornamento elenco attrezzature",
  "Revisione - Cambio figure sulla sicurezza",
  "Revisione - Cambio ragione sociale",
  "Revisione - Aggiornamento ambienti di lavoro",
  "Revisione - Cambio datore di lavoro",
] as const;
