"""AI-proposed MoVaRisCh exposure inputs for one substance.

N2O asked for the chemical-risk annex as a new allegato (WeTransfer of
2026-12-15, model ``Rischio_ChimTel_00546_10.2026.docx``). Each scheda needs
seven exposure inputs that the operator would otherwise pick from long
option lists: physical-state tier, quantity, type of use, type of control,
exposure time, distance and dermal contact. The safety data sheet and the
activity already imply most of them, so the model proposes them and the
operator reviews (spec ``docs/context/RISCHIO_CHIMICO_MAPPING.md`` §6).

The highest-value call is the volatility tier for liquids: the third-party
tool N2O used before printed ``D = 0`` for a generic "Liquido", which zeroed
the inhalation route. The schema only admits the four documented tiers.

Privacy contract (CLAUDE.md): the prompt carries the product's SDS fields,
the job title (mansione) and the ambiente name and type. Never a worker's
name, codice fiscale or health data. ``build_context`` is the single place
the prompt is composed so a test can assert that.

Note: ``from __future__ import annotations`` is deliberately NOT used here,
for the same reason as in gestanti_suggester (Pydantic and Literal aliases).
"""

import logging

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.rischio_chimico import RischioChimicoSuggestion
from app.services.ai.client import generate_structured

logger = logging.getLogger(__name__)

MAX_FRASI_IN_PROMPT = 40


class SostanzaContesto(BaseModel):
    """What crosses the privacy boundary about the product: SDS facts only."""

    model_config = ConfigDict(extra="forbid")

    nome_prodotto: str
    stato_miscela: str | None = None
    frasi_h: list[str] = Field(default_factory=list)
    pittogrammi: list[str] = Field(default_factory=list)
    attivita_uso: str | None = None
    destinazione_uso: str | None = None


class LavoroContesto(BaseModel):
    """Where and by whom the product is used, without naming anyone."""

    model_config = ConfigDict(extra="forbid")

    attivita_azienda: str | None = None
    mansione: str | None = None
    ambiente_nome: str | None = None
    ambiente_tipo: str | None = None
    ambiente_descrizione: str | None = None


SYSTEM_PROMPT = (
    "Sei un tecnico della prevenzione esperto di rischio chimico (Titolo IX "
    "Capo I D.Lgs. 81/2008) e del modello MoVaRisCh delle Regioni Toscana, "
    "Emilia-Romagna e Lombardia. Proponi i parametri di esposizione per una "
    "sostanza o miscela usata in azienda, scegliendo ESATTAMENTE tra le "
    "opzioni ammesse dallo schema. Regole del modello:\n"
    "- Proprietà chimico-fisiche: i liquidi vanno sempre classificati come "
    "'Bassa Volatilità' oppure 'Media / Alta volatilità e Polveri fini', "
    "mai come generico liquido. Il confine del modello è la retta "
    "Teb = 5 x Toperativa + 50: a temperatura ambiente (20 °C) un liquido "
    "con temperatura di ebollizione superiore a 150 °C ha bassa volatilità, "
    "uno con ebollizione pari o inferiore a 150 °C ha media o alta "
    "volatilità. Le polveri fini vanno nella stessa classe media/alta. Creme, paste, cere e solidi "
    "in pezzi sono 'Solido - Nebbia'. Aerosol e gas sono 'Stato gassoso'.\n"
    "- Quantità in uso: quantità usata nella giornata lavorativa.\n"
    "- Tipologia d'uso e di controllo, tempo di esposizione giornaliero e "
    "distanza del lavoratore dalla sorgente secondo la descrizione "
    "dell'attività.\n"
    "- Via cutanea: applicabile se una frase H indica pericolo per la pelle "
    "o assorbimento cutaneo, o se l'attività comporta contatto diretto "
    "(es. applicazione manuale).\n"
    "- In caso di incertezza scegli l'opzione che porta alla situazione "
    "peggiore, come prescrive il modello, e abbassa la confidence.\n"
    "La motivazione è in italiano, massimo 400 caratteri, e cita i dati "
    "della scheda di sicurezza su cui si basa."
)


def build_context(sostanza: SostanzaContesto, lavoro: LavoroContesto) -> str:
    """The whole user prompt. Only the two value objects reach it."""
    frasi = sostanza.frasi_h[:MAX_FRASI_IN_PROMPT]
    righe = [
        "SOSTANZA / PRODOTTO",
        f"- Nome commerciale: {sostanza.nome_prodotto}",
        f"- Stato fisico dichiarato: {sostanza.stato_miscela or 'non indicato'}",
        f"- Frasi H: {', '.join(frasi) if frasi else 'nessuna indicata'}",
        f"- Pittogrammi: {', '.join(sostanza.pittogrammi) if sostanza.pittogrammi else 'nessuno indicato'}",
        f"- Attività in cui è usato: {sostanza.attivita_uso or 'non indicata'}",
        f"- Destinazione d'uso: {sostanza.destinazione_uso or 'non indicata'}",
        "",
        "CONTESTO DI LAVORO",
        f"- Attività dell'azienda: {lavoro.attivita_azienda or 'non indicata'}",
        f"- Mansione esposta: {lavoro.mansione or 'tutte le mansioni che usano il prodotto'}",
        f"- Ambiente: {lavoro.ambiente_nome or 'non indicato'}"
        + (f" ({lavoro.ambiente_tipo})" if lavoro.ambiente_tipo else ""),
    ]
    if lavoro.ambiente_descrizione:
        righe.append(f"- Descrizione dell'ambiente: {lavoro.ambiente_descrizione}")
    righe += [
        "",
        "Proponi i parametri di esposizione MoVaRisCh per questo prodotto.",
    ]
    return "\n".join(righe)


def sanitize_suggestion(s: RischioChimicoSuggestion) -> RischioChimicoSuggestion:
    """Keep the proposal internally consistent.

    A dermal route with "Nessun contatto" is not a dermal route: the scheda
    would print Ecute for a contact the model itself says does not happen.
    """
    if s.via_cutanea_applicabile and s.contatto_cutaneo == "Nessun contatto":
        s = s.model_copy(update={"via_cutanea_applicabile": False})
    if not s.via_cutanea_applicabile and s.contatto_cutaneo != "Nessun contatto":
        s = s.model_copy(update={"via_cutanea_applicabile": True})
    motivazione = (s.motivazione or "").strip()
    if len(motivazione) > 600:
        motivazione = motivazione[:597].rstrip() + "..."
    return s.model_copy(update={"motivazione": motivazione})


async def suggest_rischio_chimico(
    sostanza: SostanzaContesto, lavoro: LavoroContesto
) -> RischioChimicoSuggestion:
    response = await generate_structured(
        prompt=build_context(sostanza, lavoro),
        schema=RischioChimicoSuggestion,
        system=SYSTEM_PROMPT,
        reasoning_effort="medium",
    )
    return sanitize_suggestion(response)
