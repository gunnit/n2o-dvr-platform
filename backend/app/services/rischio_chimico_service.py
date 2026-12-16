"""Glue between a stored MoVaRisCh exposure row and the calculator.

The API recomputes the derived columns on every save, so the document and
the screen always show the same numbers the inputs produce. The maths is in
``app.services.movarisch_calculator``; this module only decides when a row
has enough inputs to be scored and copies the result onto it.
"""

from __future__ import annotations

from typing import Any

from app.services.movarisch_calculator import assess

#: Derived columns that a recompute owns. Cleared together when the inputs
#: are incomplete, so a half-edited row never keeps stale results.
DERIVED_FIELDS = (
    "p_score", "governing_code", "is_cancerogeno", "d_ind", "u_ind", "c_ind",
    "i_ind", "einal", "rinal", "ecute", "rcute", "rcum", "r_governing",
    "zona", "livello_salute", "livello_sicurezza",
)

#: Inputs without which no scheda can be scored. Distance is not here: the
#: model's own guidance is to assume the worst case (< 1 m) when unknown
#: (spec RISCHIO_CHIMICO_MAPPING.md §4, rule 3).
REQUIRED_INPUTS = (
    "proprieta_fisiche", "quantita_classe", "tipologia_uso",
    "tipologia_controllo", "tempo_esposizione",
)

DEFAULT_DISTANZA = "< 1 m"


def missing_inputs(row: Any) -> list[str]:
    missing = [f for f in REQUIRED_INPUTS if not getattr(row, f, None)]
    if getattr(row, "via_cutanea_applicabile", False) and not getattr(row, "contatto_cutaneo", None):
        missing.append("contatto_cutaneo")
    return missing


def recompute(row: Any, frasi_h: list[str] | None) -> bool:
    """Score ``row`` in place. Returns False (and clears results) when the
    inputs are incomplete."""
    if missing_inputs(row):
        for field in DERIVED_FIELDS:
            setattr(row, field, False if field == "is_cancerogeno" else None)
        return False

    if not row.distanza_classe:
        row.distanza_classe = DEFAULT_DISTANZA
    result = assess(
        frasi=list(frasi_h or []),
        proprieta_fisiche=row.proprieta_fisiche,
        quantita=row.quantita_classe,
        tipologia_uso=row.tipologia_uso,
        tipologia_controllo=row.tipologia_controllo,
        tempo_esposizione=row.tempo_esposizione,
        distanza=row.distanza_classe,
        via_cutanea_applicabile=bool(row.via_cutanea_applicabile),
        contatto_cutaneo=row.contatto_cutaneo or "Nessun contatto",
    )
    ind = result["indicators"]
    row.p_score = result["p"]
    row.governing_code = result["governing_code"]
    row.is_cancerogeno = result["is_cancerogeno"]
    row.d_ind = ind["d_ind"]
    row.u_ind = ind["u_ind"]
    row.c_ind = ind["c_ind"]
    row.i_ind = ind["i_ind"]
    row.einal = result["einal"]
    row.rinal = result["rinal"]
    row.ecute = result["ecute"]
    row.rcute = result["rcute"]
    row.rcum = result["rcum"]
    row.r_governing = result["r_governing"]
    row.zona = result["zona"]
    row.livello_salute = result["livello_salute"]
    row.livello_sicurezza = result["livello_sicurezza"]
    return True
