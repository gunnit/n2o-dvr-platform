"""Assessment-data loaders used by multiple generators.

Each function returns a list of model instances for the azienda.
Loads are async, reused across generators to avoid N+1 in Celery task.
"""

import uuid
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.azienda_foto_presentazione import AziendaFotoPresentazione
from app.models.biologico_valutazione import BiologicoValutazione
from app.models.duvri import Duvri
from app.models.gestanti_valutazione import (
    GestantiMansioneValutazione,
    GestantiValutazione,
)
from app.models.haccp_form import HaccpConfig, HaccpFormState
from app.models.incendio_valutazione import IncendioValutazione
from app.models.microclima_valutazione import MicroclimaValutazione
from app.models.mmc_valutazione import MmcValutazione
from app.models.pee_plan import PeePlan
from app.models.pos import Pos
from app.models.rischio_chimico_esposizione import RischioChimicoEsposizione
from app.models.stress_valutazione import StressValutazione
from app.models.vdt_valutazione import VdtValutazione


async def load_mmc(db: AsyncSession, azienda_id: uuid.UUID) -> list[MmcValutazione]:
    r = await db.execute(select(MmcValutazione).where(MmcValutazione.azienda_id == azienda_id))
    return list(r.scalars().all())


async def load_vdt(db: AsyncSession, azienda_id: uuid.UUID) -> list[VdtValutazione]:
    r = await db.execute(select(VdtValutazione).where(VdtValutazione.azienda_id == azienda_id))
    return list(r.scalars().all())


async def load_stress(db: AsyncSession, azienda_id: uuid.UUID) -> StressValutazione | None:
    r = await db.execute(select(StressValutazione).where(StressValutazione.azienda_id == azienda_id).limit(1))
    return r.scalar_one_or_none()


async def load_stress_all(db: AsyncSession, azienda_id: uuid.UUID) -> list[StressValutazione]:
    """Every stress valutazione of the azienda: the generale one (mansione
    NULL) first, then one per mansione in alphabetical order."""
    r = await db.execute(
        select(StressValutazione)
        .where(StressValutazione.azienda_id == azienda_id)
        .order_by(
            StressValutazione.mansione.is_not(None),
            func.lower(StressValutazione.mansione),
        )
    )
    return list(r.scalars().all())


async def load_incendio(db: AsyncSession, azienda_id: uuid.UUID) -> list[IncendioValutazione]:
    # Same order as the list endpoint (creation = the order the operator
    # entered the areas), so the allegato and the form agree.
    r = await db.execute(
        select(IncendioValutazione)
        .where(IncendioValutazione.azienda_id == azienda_id)
        .order_by(IncendioValutazione.created_at, IncendioValutazione.id)
    )
    return list(r.scalars().all())


async def load_rischio_chimico(db: AsyncSession, azienda_id: uuid.UUID) -> list[RischioChimicoEsposizione]:
    # Same order as the list endpoint, so the schede print in the order the
    # operator entered them.
    r = await db.execute(
        select(RischioChimicoEsposizione)
        .where(RischioChimicoEsposizione.azienda_id == azienda_id)
        .order_by(RischioChimicoEsposizione.created_at, RischioChimicoEsposizione.id)
    )
    return list(r.scalars().all())


async def load_microclima(db: AsyncSession, azienda_id: uuid.UUID) -> list[MicroclimaValutazione]:
    r = await db.execute(select(MicroclimaValutazione).where(MicroclimaValutazione.azienda_id == azienda_id))
    return list(r.scalars().all())


async def load_gestanti(db: AsyncSession, azienda_id: uuid.UUID) -> list[GestantiValutazione]:
    # selectinload persona so the allegato generator can render
    # `g.persona.nominativo` without triggering MissingGreenlet in the
    # async session. Feedback #32 — without this the lavoratrice's
    # name silently rendered as "—" on every scheda.
    r = await db.execute(
        select(GestantiValutazione)
        .options(selectinload(GestantiValutazione.persona))
        .where(GestantiValutazione.azienda_id == azienda_id)
    )
    return list(r.scalars().all())


async def load_gestanti_mansioni(
    db: AsyncSession, azienda_id: uuid.UUID
) -> list[GestantiMansioneValutazione]:
    """Preventive per-mansione valutazioni (art. 11 D.Lgs. 151/2001).

    No relationships — plain rows, ordered by mansione for stable output.
    """
    r = await db.execute(
        select(GestantiMansioneValutazione)
        .where(GestantiMansioneValutazione.azienda_id == azienda_id)
        .order_by(GestantiMansioneValutazione.mansione)
    )
    return list(r.scalars().all())


async def load_biologico(db: AsyncSession, azienda_id: uuid.UUID, settore: str | None = None) -> list[BiologicoValutazione]:
    stmt = select(BiologicoValutazione).where(BiologicoValutazione.azienda_id == azienda_id)
    if settore:
        stmt = stmt.where(BiologicoValutazione.settore == settore)
    r = await db.execute(stmt)
    return list(r.scalars().all())


async def load_haccp(db: AsyncSession, azienda_id: uuid.UUID) -> tuple[HaccpConfig | None, list[HaccpFormState]]:
    r = await db.execute(select(HaccpConfig).where(HaccpConfig.azienda_id == azienda_id).limit(1))
    config = r.scalar_one_or_none()
    r = await db.execute(
        select(HaccpFormState).where(HaccpFormState.azienda_id == azienda_id).order_by(HaccpFormState.form_code)
    )
    forms = list(r.scalars().all())
    return config, forms


async def load_pee(db: AsyncSession, azienda_id: uuid.UUID, tipo: str = "azienda") -> PeePlan | None:
    r = await db.execute(
        select(PeePlan).where(PeePlan.azienda_id == azienda_id, PeePlan.tipo == tipo).limit(1)
    )
    return r.scalar_one_or_none()


async def load_duvri(db: AsyncSession, azienda_id: uuid.UUID) -> list[Duvri]:
    r = await db.execute(select(Duvri).where(Duvri.azienda_id == azienda_id))
    return list(r.scalars().all())


async def load_pos(db: AsyncSession, azienda_id: uuid.UUID) -> list[Pos]:
    r = await db.execute(select(Pos).where(Pos.azienda_id == azienda_id))
    return list(r.scalars().all())


async def load_foto_presentazione(
    db: AsyncSession, azienda_id: uuid.UUID
) -> tuple[bytes, str] | None:
    """The company photo as ``(document_image_bytes, content_type)``, if any."""
    r = await db.execute(
        select(
            AziendaFotoPresentazione.document_image_bytes,
            AziendaFotoPresentazione.content_type,
        ).where(AziendaFotoPresentazione.azienda_id == azienda_id)
    )
    row = r.first()
    return (bytes(row[0]), row[1]) if row else None
