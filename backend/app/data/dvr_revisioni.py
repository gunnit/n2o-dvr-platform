"""Reasons an operator can give when issuing a DVR, printed in the DVR's
Storico revisioni table. The list is N2O's own (feedback of 23 Dec 2026),
in their order and wording."""

MOTIVAZIONI_REVISIONE_DVR: list[str] = [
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
]

OPTION_KEY = "motivazione_revisione"


def default_motivazione(version: int) -> str:
    """What a DVR issued without a chosen reason says: the first issue is an
    emission, any later one an update under art. 29 c.3."""
    return "Emissione" if version <= 1 else "Aggiornamento ex art. 29 c.3"
