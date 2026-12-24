"""Dispatch tipo_documento -> generator class.

Each new generator registers here. Called from Celery task.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.services.document_generator.base import BaseDocumentGenerator


# Lazy imports to keep import graph clean at module load time.
def get_generator_for(
    tipo_documento: str,
    azienda_id: uuid.UUID,
    db: AsyncSession,
    options: dict | None = None,
    version: int | None = None,
) -> BaseDocumentGenerator:
    """Return a generator instance for the given tipo_documento string.

    tipo_documento values match DOCUMENT_TYPES keys in reference_data.py:
      DVR_MASTER, ALLEGATO_MMC, ALLEGATO_VDT, ALLEGATO_STRESS, ALLEGATO_GESTANTI,
      ALLEGATO_INCENDIO, ALLEGATO_MICROCLIMA, ALLEGATO_MICROCLIMA_SEVERO,
      ALLEGATO_BIOLOGICO_ALIMENTARE, ALLEGATO_BIOLOGICO_ASILO,
      ALLEGATO_BIOLOGICO_DENTISTI, ALLEGATO_RISCHIO_CHIMICO, PEE_AZIENDA, PEE_COMUNE, HACCP,
      HACCP_FORMS, DUVRI, POS.

    The optional ``options`` dict is forwarded to the generator so per-run
    config (e.g. HACCP forms ``selected_codes``) can flow from the API
    request through the Celery task into the generator (US-4.4).

    ``version`` is the ``DocumentoGenerato.versione`` this run is producing.
    Pass it whenever a row exists: without it a generator has to infer the
    revision number from the table, and the row it is currently filling in is
    already there to be counted (see ``BaseDocumentGenerator.resolve_version``).
    """
    t = (tipo_documento or "").upper().replace("-", "_")

    if t == "DVR_MASTER":
        from app.services.document_generator.dvr_master import DVRMasterGenerator
        return DVRMasterGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_MMC":
        from app.services.document_generator.allegato_mmc import AllegatoMmcGenerator
        return AllegatoMmcGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_VDT":
        from app.services.document_generator.allegato_vdt import AllegatoVdtGenerator
        return AllegatoVdtGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_STRESS":
        from app.services.document_generator.allegato_stress import AllegatoStressGenerator
        return AllegatoStressGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_GESTANTI":
        from app.services.document_generator.allegato_gestanti import AllegatoGestantiGenerator
        return AllegatoGestantiGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_INCENDIO":
        from app.services.document_generator.allegato_incendio import AllegatoIncendioGenerator
        return AllegatoIncendioGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_MICROCLIMA":
        from app.services.document_generator.allegato_microclima import AllegatoMicroclimaGenerator
        return AllegatoMicroclimaGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_MICROCLIMA_SEVERO":
        from app.services.document_generator.allegato_microclima_severo import AllegatoMicroclimaSeveroGenerator
        return AllegatoMicroclimaSeveroGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_BIOLOGICO_ALIMENTARE":
        from app.services.document_generator.allegato_biologico_alimentare import AllegatoBiologicoAlimentareGenerator
        return AllegatoBiologicoAlimentareGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_BIOLOGICO_ASILO":
        from app.services.document_generator.allegato_biologico_asilo import AllegatoBiologicoAsiloGenerator
        return AllegatoBiologicoAsiloGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_BIOLOGICO_DENTISTI":
        from app.services.document_generator.allegato_biologico_dentisti import AllegatoBiologicoDentistiGenerator
        return AllegatoBiologicoDentistiGenerator(azienda_id, db, version=version)

    if t == "ALLEGATO_RISCHIO_CHIMICO":
        from app.services.document_generator.allegato_rischio_chimico import AllegatoRischioChimicoGenerator
        return AllegatoRischioChimicoGenerator(azienda_id, db, version=version)

    if t == "PEE_AZIENDA":
        from app.services.document_generator.pee_azienda import PeeAziendaGenerator
        return PeeAziendaGenerator(azienda_id, db, version=version)

    if t == "PEE_COMUNE":
        from app.services.document_generator.pee_comune import PeeComuneGenerator
        return PeeComuneGenerator(azienda_id, db, version=version)

    if t == "HACCP":
        from app.services.document_generator.haccp_manuale import HaccpManualeGenerator
        return HaccpManualeGenerator(azienda_id, db, version=version)

    if t == "HACCP_FORMS":
        from app.services.document_generator.haccp_forms import HaccpFormsGenerator
        # US-4.4: subset selection comes via options.selected_codes.
        return HaccpFormsGenerator(azienda_id, db, options=options, version=version)

    if t == "DUVRI":
        from app.services.document_generator.duvri import DuvriGenerator
        return DuvriGenerator(azienda_id, db, version=version)

    if t == "POS":
        from app.services.document_generator.pos import PosGenerator
        return PosGenerator(azienda_id, db, version=version)

    raise ValueError(f"Unknown tipo_documento: {tipo_documento}")


# The 18 document types exposed on the dashboard (HACCP_FORMS, the 16 schede, counts as one deliverable).
# ALLEGATO_RISCHIO_CHIMICO joined on N2O's request of 2026-12-15.
ALL_DOCUMENT_TYPES: list[str] = [
    "DVR_MASTER",
    "ALLEGATO_MMC",
    "ALLEGATO_VDT",
    "ALLEGATO_STRESS",
    "ALLEGATO_GESTANTI",
    "ALLEGATO_INCENDIO",
    "ALLEGATO_MICROCLIMA",
    "ALLEGATO_MICROCLIMA_SEVERO",
    "ALLEGATO_BIOLOGICO_ALIMENTARE",
    "ALLEGATO_BIOLOGICO_ASILO",
    "ALLEGATO_BIOLOGICO_DENTISTI",
    "ALLEGATO_RISCHIO_CHIMICO",
    "PEE_AZIENDA",
    "PEE_COMUNE",
    "HACCP",
    "HACCP_FORMS",
    "DUVRI",
    "POS",
]
