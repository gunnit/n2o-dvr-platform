"""Rischio chimico (MoVaRisCh) exposures — the data behind the
ALLEGATO_RISCHIO_CHIMICO annex N2O asked for on 2026-12-15.

One row is one scheda di rischio: a substance, optionally narrowed to one
worker (``persona_id``) or one ambiente. N2O's model of 10.2026 prints one
scheda per product and declares every exposed worker exposed to all of
them, so ``persona_id`` is usually left empty.

The operator (or the AI suggester) provides the exposure inputs; the server
runs the MoVaRisCh maths on every save, so the derived columns can never
drift from the inputs. Spec: docs/context/RISCHIO_CHIMICO_MAPPING.md.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.entitlements import Entitlements, get_entitlements
from app.billing.metering import metered
from app.core.exceptions import BadRequestError, NotFoundError
from app.core.permissions import ASSESSMENTS_WRITE
from app.db.session import get_db
from app.dependencies import get_current_org, require_capability
from app.models.ambiente import Ambiente
from app.models.azienda import Azienda
from app.models.persona import Persona
from app.models.rischio_chimico_esposizione import RischioChimicoEsposizione
from app.models.sostanza_chimica import SostanzaChimica
from app.schemas.rischio_chimico import (
    RischioChimicoEsposizioneCreate,
    RischioChimicoEsposizioneResponse,
    RischioChimicoEsposizioneUpdate,
    RischioChimicoSuggestion,
    RischioChimicoSuggestRequest,
)
from app.services.ai.rischio_chimico_suggester import (
    LavoroContesto,
    SostanzaContesto,
    suggest_rischio_chimico,
)
from app.services.rischio_chimico_service import recompute

_NOT_NULL_FLAGS = {"ai_suggested", "human_reviewed", "via_cutanea_applicabile"}

router = APIRouter(
    prefix="/aziende/{azienda_id}/rischio-chimico", tags=["rischio-chimico"]
)


async def _get_azienda_or_404(
    azienda_id: uuid.UUID, org_id: uuid.UUID, db: AsyncSession
) -> Azienda:
    result = await db.execute(
        select(Azienda).where(
            Azienda.id == azienda_id, Azienda.organization_id == org_id
        )
    )
    az = result.scalar_one_or_none()
    if not az:
        raise NotFoundError("Azienda non trovata")
    return az


async def _owned(model, row_id: uuid.UUID | None, azienda_id: uuid.UUID, db: AsyncSession, label: str):
    """The referenced row, if it belongs to this azienda; 400 otherwise."""
    if row_id is None:
        return None
    result = await db.execute(
        select(model).where(model.id == row_id, model.azienda_id == azienda_id)
    )
    row = result.scalar_one_or_none()
    if row is None:
        raise BadRequestError(f"{label} non appartiene a questa azienda")
    return row


async def _get_row_or_404(
    azienda_id: uuid.UUID, esposizione_id: uuid.UUID, db: AsyncSession
) -> RischioChimicoEsposizione:
    result = await db.execute(
        select(RischioChimicoEsposizione).where(
            RischioChimicoEsposizione.id == esposizione_id,
            RischioChimicoEsposizione.azienda_id == azienda_id,
        )
    )
    row = result.scalar_one_or_none()
    if not row:
        raise NotFoundError("Scheda di rischio chimico non trovata")
    return row


async def _recompute(row: RischioChimicoEsposizione, azienda_id: uuid.UUID, db: AsyncSession) -> None:
    sostanza = await _owned(SostanzaChimica, row.sostanza_id, azienda_id, db, "sostanza_id")
    recompute(row, sostanza.frasi_h if sostanza else None)


@router.get("", response_model=list[RischioChimicoEsposizioneResponse])
async def list_esposizioni(
    azienda_id: uuid.UUID,
    org_id: uuid.UUID = Depends(get_current_org),
    db: AsyncSession = Depends(get_db),
) -> list[RischioChimicoEsposizione]:
    await _get_azienda_or_404(azienda_id, org_id, db)
    result = await db.execute(
        select(RischioChimicoEsposizione)
        .where(RischioChimicoEsposizione.azienda_id == azienda_id)
        .order_by(RischioChimicoEsposizione.created_at)
    )
    return list(result.scalars().all())


@router.post(
    "",
    response_model=RischioChimicoEsposizioneResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_capability(ASSESSMENTS_WRITE))],
)
async def create_esposizione(
    azienda_id: uuid.UUID,
    body: RischioChimicoEsposizioneCreate,
    org_id: uuid.UUID = Depends(get_current_org),
    db: AsyncSession = Depends(get_db),
) -> RischioChimicoEsposizione:
    await _get_azienda_or_404(azienda_id, org_id, db)
    payload = body.model_dump()
    if payload.get("sostanza_id") is None:
        raise BadRequestError("Selezionare la sostanza o il prodotto")
    await _owned(Persona, payload.get("persona_id"), azienda_id, db, "persona_id")
    await _owned(Ambiente, payload.get("ambiente_id"), azienda_id, db, "ambiente_id")

    row = RischioChimicoEsposizione(azienda_id=azienda_id, **payload)
    await _recompute(row, azienda_id, db)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.post(
    "/suggerisci",
    response_model=RischioChimicoSuggestion,
    dependencies=[Depends(require_capability(ASSESSMENTS_WRITE))],
)
async def suggerisci_esposizione(
    azienda_id: uuid.UUID,
    body: RischioChimicoSuggestRequest,
    org_id: uuid.UUID = Depends(get_current_org),
    ent: Entitlements = Depends(get_entitlements),
    db: AsyncSession = Depends(get_db),
) -> RischioChimicoSuggestion:
    """AI-propose the seven MoVaRisCh inputs for one product.

    Nothing is persisted: the operator reviews the proposal in the form and
    saves it through POST / PATCH, which is where the maths runs. The model
    sees the product's SDS fields, the mansione and the ambiente — never a
    worker's name or codice fiscale.
    """
    azienda = await _get_azienda_or_404(azienda_id, org_id, db)
    sostanza = await _owned(SostanzaChimica, body.sostanza_id, azienda_id, db, "sostanza_id")
    persona = await _owned(Persona, body.persona_id, azienda_id, db, "persona_id")
    ambiente = await _owned(Ambiente, body.ambiente_id, azienda_id, db, "ambiente_id")

    sostanza_ctx = SostanzaContesto(
        nome_prodotto=sostanza.nome_prodotto,
        stato_miscela=sostanza.stato_miscela,
        frasi_h=list(sostanza.frasi_h or []),
        pittogrammi=list(sostanza.pittogrammi or []),
        attivita_uso=sostanza.attivita_uso,
        destinazione_uso=sostanza.destinazione_uso,
    )
    lavoro_ctx = LavoroContesto(
        attivita_azienda=getattr(azienda, "descrizione_attivita", None)
        or getattr(azienda, "codice_ateco", None),
        mansione=persona.mansione if persona else None,
        ambiente_nome=ambiente.nome if ambiente else None,
        ambiente_tipo=ambiente.tipo if ambiente else None,
        ambiente_descrizione=ambiente.descrizione_attivita if ambiente else None,
    )

    # One billable action per (product, worker, ambiente): re-clicking the
    # button for the same scheda is not charged twice.
    key = f"rischio-chimico:{azienda_id}:{body.sostanza_id}:{body.persona_id}:{body.ambiente_id}"
    async with metered(org_id, "reasoning", key, db, ent):
        return await suggest_rischio_chimico(sostanza_ctx, lavoro_ctx)


@router.get("/{esposizione_id}", response_model=RischioChimicoEsposizioneResponse)
async def get_esposizione(
    azienda_id: uuid.UUID,
    esposizione_id: uuid.UUID,
    org_id: uuid.UUID = Depends(get_current_org),
    db: AsyncSession = Depends(get_db),
) -> RischioChimicoEsposizione:
    await _get_azienda_or_404(azienda_id, org_id, db)
    return await _get_row_or_404(azienda_id, esposizione_id, db)


@router.patch(
    "/{esposizione_id}",
    response_model=RischioChimicoEsposizioneResponse,
    dependencies=[Depends(require_capability(ASSESSMENTS_WRITE))],
)
async def update_esposizione(
    azienda_id: uuid.UUID,
    esposizione_id: uuid.UUID,
    body: RischioChimicoEsposizioneUpdate,
    org_id: uuid.UUID = Depends(get_current_org),
    db: AsyncSession = Depends(get_db),
) -> RischioChimicoEsposizione:
    await _get_azienda_or_404(azienda_id, org_id, db)
    row = await _get_row_or_404(azienda_id, esposizione_id, db)

    updates = body.model_dump(exclude_unset=True)
    if "sostanza_id" in updates and updates["sostanza_id"] is None:
        raise BadRequestError("Selezionare la sostanza o il prodotto")
    if "persona_id" in updates:
        await _owned(Persona, updates["persona_id"], azienda_id, db, "persona_id")
    if "ambiente_id" in updates:
        await _owned(Ambiente, updates["ambiente_id"], azienda_id, db, "ambiente_id")

    for k, v in updates.items():
        if v is None and k in _NOT_NULL_FLAGS:
            continue  # the columns are NOT NULL; null means "unchanged"
        setattr(row, k, v)
    await _recompute(row, azienda_id, db)

    await db.commit()
    await db.refresh(row)
    return row


@router.delete(
    "/{esposizione_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_capability(ASSESSMENTS_WRITE))],
)
async def delete_esposizione(
    azienda_id: uuid.UUID,
    esposizione_id: uuid.UUID,
    org_id: uuid.UUID = Depends(get_current_org),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _get_azienda_or_404(azienda_id, org_id, db)
    row = await _get_row_or_404(azienda_id, esposizione_id, db)
    await db.delete(row)
    await db.commit()
