"""Survey drafts and status changes, over HTTP and against a real Postgres.

`test_survey_step_api.py` covers how a saved step moves the status. This file
covers the rest of the lifecycle:

- what the operator typed in step 1 is still there when the survey is reopened;
- complete, sign and reopen change the status only when they should, and a
  refused call leaves the survey as it was;
- the batch generation gate reads that status;
- a draft edit marks finished documents as out of date, and only those.

Every company and person here is made up. Nothing is generated: the gate tests
stop at the refusal, or ask the precondition helper directly.

Needs a Postgres (DATABASE_URL); skipped otherwise, like the other DB tests.
"""

from __future__ import annotations

import base64
import uuid

import pytest
from sqlalchemy import select

from app.models.ambiente import Ambiente
from app.models.azienda import Azienda
from app.models.documento_generato import DocumentoGenerato
from app.models.persona import Persona
from tests.test_survey_step_api import _reachable, _with_aziende

pytestmark = pytest.mark.skipif(
    not _reachable(), reason="needs a reachable Postgres in DATABASE_URL"
)

# Not pictures: the endpoint stores the bytes and only checks their length.
_SIGNATURE = b"\x89PNG\r\n\x1a\n" + b"synthetic-signature-one".ljust(40, b".")
_SIGNATURE_2 = b"\x89PNG\r\n\x1a\n" + b"synthetic-signature-two".ljust(40, b".")


def _sign_body(png: bytes = _SIGNATURE, name: str = "Firmatario Prova") -> dict:
    encoded = base64.b64encode(png).decode()
    return {
        "signature_data_url": f"data:image/png;base64,{encoded}",
        "signed_by_name": name,
    }


def _session():
    from app.db.session import async_session_factory

    return async_session_factory()


async def _load(azienda_id: uuid.UUID) -> Azienda:
    async with _session() as s:
        return (
            await s.execute(select(Azienda).where(Azienda.id == azienda_id))
        ).scalar_one()


async def _add_room(azienda_id: uuid.UUID) -> None:
    async with _session() as s:
        s.add(Ambiente(azienda_id=azienda_id, nome="Locale prova", tipo="ufficio"))
        await s.commit()


async def _add_worker(azienda_id: uuid.UUID, *, rspp: bool = False) -> None:
    async with _session() as s:
        s.add(
            Persona(azienda_id=azienda_id, nominativo="Persona Prova", ruolo_rspp=rspp)
        )
        await s.commit()


async def _fill(azienda_id: uuid.UUID) -> None:
    """The least a survey needs before it can be completed or signed."""
    await _add_room(azienda_id)
    await _add_worker(azienda_id, rspp=True)


# --- step 1: what was typed is still there ---------------------------------

_STEP_ONE = {
    "ragione_sociale": "Prova Srl",
    "sede_legale_via": "Via Inventata 1",
    "sede_legale_citta": "Cittaprova",
    "sede_operativa_via": "Via Inventata 2",
    "sede_operativa_citta": "Borgoprova",
    "attivita": "Attività di prova",
    "codice_ateco": "25.62.00",
    "orario_lavoro": "8-17",
    "metratura_totale": 120.5,
    "zona_sismica": 3,
    "descrizione_attivita": "Descrizione di prova",
    "contesto_territoriale": "Contesto di prova",
}


def test_every_step_one_field_is_read_back_when_the_survey_is_reopened():
    async def body(client, headers, ids, read_status):
        saved = await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/1",
            json={"data": _STEP_ONE},
            headers=headers,
        )
        reopened = await client.get(
            f"/api/v1/aziende/{ids[0]}/survey", headers=headers
        )
        return saved, reopened

    saved, reopened = _with_aziende(["draft"], body)
    assert saved.status_code == 200, saved.text
    azienda = reopened.json()["azienda"]
    assert {key: azienda[key] for key in _STEP_ONE} == _STEP_ONE
    assert azienda["survey_status"] == "step_1"


def test_a_step_one_payload_cannot_set_the_status_or_the_signature():
    async def body(client, headers, ids, read_status):
        before = await _load(ids[0])
        resp = await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/1",
            json={
                "data": {
                    "attivita": "Attività di prova",
                    "survey_status": "firmato",
                    "firma_signed_by_name": "Firmatario Prova",
                    "organization_id": str(uuid.uuid4()),
                }
            },
            headers=headers,
        )
        return resp, before, await _load(ids[0])

    resp, before, after = _with_aziende(["draft"], body)
    assert resp.status_code == 200, resp.text
    assert after.attivita == "Attività di prova"
    assert after.survey_status == "step_1"
    assert after.firma_signed_by_name is None
    assert after.organization_id == before.organization_id


def test_an_autosave_changes_only_the_fields_it_carries():
    """The wizard autosaves the difference: one field typed, one cleared."""

    async def body(client, headers, ids, read_status):
        await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/1",
            json={"data": _STEP_ONE},
            headers=headers,
        )
        resp = await client.put(
            f"/api/v1/aziende/{ids[0]}",
            json={"orario_lavoro": "9-18", "zona_sismica": None},
            headers=headers,
        )
        reopened = await client.get(
            f"/api/v1/aziende/{ids[0]}/survey", headers=headers
        )
        return resp, reopened

    resp, reopened = _with_aziende(["step_4"], body)
    assert resp.status_code == 200, resp.text
    azienda = reopened.json()["azienda"]
    expected = {**_STEP_ONE, "orario_lavoro": "9-18", "zona_sismica": None}
    assert {key: azienda[key] for key in expected} == expected
    assert azienda["survey_status"] == "step_4"


@pytest.mark.parametrize("step", [0, 8])
def test_a_step_outside_the_wizard_is_refused_and_saves_nothing(step):
    async def body(client, headers, ids, read_status):
        resp = await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/{step}",
            json={"data": {"attivita": "Attività di prova"}},
            headers=headers,
        )
        return resp, await _load(ids[0])

    resp, stored = _with_aziende(["step_2"], body)
    assert resp.status_code == 400, resp.text
    assert stored.survey_status == "step_2"
    assert stored.attivita is None


# --- complete and sign: refused while incomplete ---------------------------


@pytest.mark.parametrize("action", ["complete", "sign"])
@pytest.mark.parametrize(
    ("present", "reported", "not_reported"),
    [
        ("nothing", ["almeno un ambiente di lavoro", "almeno un lavoratore"], []),
        ("room", ["almeno un lavoratore"], ["almeno un ambiente di lavoro"]),
        ("worker", ["almeno un ambiente di lavoro"], ["almeno un lavoratore"]),
    ],
)
def test_an_incomplete_survey_is_refused_and_keeps_its_status(
    action, present, reported, not_reported
):
    async def body(client, headers, ids, read_status):
        if present == "room":
            await _add_room(ids[0])
        elif present == "worker":
            await _add_worker(ids[0])
        resp = await client.post(
            f"/api/v1/aziende/{ids[0]}/survey/{action}",
            json=_sign_body() if action == "sign" else None,
            headers=headers,
        )
        return resp, await _load(ids[0])

    resp, stored = _with_aziende(["step_6"], body)
    assert resp.status_code == 400, resp.text
    for text in reported:
        assert text in resp.json()["detail"]
    for text in not_reported:
        assert text not in resp.json()["detail"]
    assert stored.survey_status == "step_6"
    assert stored.firma_png is None
    assert stored.firma_signed_at is None


def test_completing_a_filled_survey_stores_completed():
    async def body(client, headers, ids, read_status):
        await _fill(ids[0])
        resp = await client.post(
            f"/api/v1/aziende/{ids[0]}/survey/complete", headers=headers
        )
        return resp, await read_status(ids[0])

    resp, stored = _with_aziende(["step_6"], body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["survey_status"] == "completed"
    assert stored == "completed"


# --- signature and revision ------------------------------------------------


def test_signing_stores_the_signature_with_the_status():
    async def body(client, headers, ids, read_status):
        await _fill(ids[0])
        resp = await client.post(
            f"/api/v1/aziende/{ids[0]}/survey/sign",
            json=_sign_body(),
            headers=headers,
        )
        return resp, await _load(ids[0])

    resp, stored = _with_aziende(["step_6"], body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["survey_status"] == "firmato"
    assert stored.survey_status == "firmato"
    assert stored.firma_png == _SIGNATURE
    assert stored.firma_signed_at is not None
    assert stored.firma_signed_by_name == "Firmatario Prova"


@pytest.mark.parametrize(
    "data_url",
    [
        "data:image/png;base64,***not-base64-at-all***",
        # Decodes, but to fewer bytes than any drawn signature.
        "data:image/png;base64," + base64.b64encode(b"empty").decode(),
    ],
    ids=["not-base64", "too-short"],
)
def test_an_unreadable_signature_leaves_the_survey_unsigned(data_url):
    async def body(client, headers, ids, read_status):
        await _fill(ids[0])
        resp = await client.post(
            f"/api/v1/aziende/{ids[0]}/survey/sign",
            json={"signature_data_url": data_url},
            headers=headers,
        )
        return resp, await _load(ids[0])

    resp, stored = _with_aziende(["step_6"], body)
    assert resp.status_code == 400, resp.text
    assert stored.survey_status == "step_6"
    assert stored.firma_png is None
    assert stored.firma_signed_at is None


def test_reopening_keeps_the_old_signature_until_a_new_one_replaces_it():
    async def body(client, headers, ids, read_status):
        base = f"/api/v1/aziende/{ids[0]}/survey"
        await _fill(ids[0])
        await client.post(f"{base}/sign", json=_sign_body(), headers=headers)
        signed = await _load(ids[0])
        revision = await client.post(f"{base}/revision", headers=headers)
        reopened = await _load(ids[0])
        again = await client.post(
            f"{base}/sign",
            json=_sign_body(_SIGNATURE_2, "Secondo Firmatario"),
            headers=headers,
        )
        return signed, revision, reopened, again, await _load(ids[0])

    signed, revision, reopened, again, resigned = _with_aziende(["step_6"], body)
    assert revision.status_code == 200, revision.text
    assert revision.json()["survey_status"] == "in_revisione"
    assert reopened.survey_status == "in_revisione"
    assert reopened.firma_png == _SIGNATURE
    assert reopened.firma_signed_at == signed.firma_signed_at
    assert reopened.firma_signed_by_name == "Firmatario Prova"

    assert again.status_code == 200, again.text
    assert resigned.survey_status == "firmato"
    assert resigned.firma_png == _SIGNATURE_2
    assert resigned.firma_signed_by_name == "Secondo Firmatario"
    assert resigned.firma_signed_at > signed.firma_signed_at


def test_completing_a_signed_survey_keeps_the_signature():
    """«Completa sopralluogo» comes after the signature in the wizard."""

    async def body(client, headers, ids, read_status):
        base = f"/api/v1/aziende/{ids[0]}/survey"
        await _fill(ids[0])
        await client.post(f"{base}/sign", json=_sign_body(), headers=headers)
        signed = await _load(ids[0])
        resp = await client.post(f"{base}/complete", headers=headers)
        return signed, resp, await _load(ids[0])

    signed, resp, stored = _with_aziende(["step_6"], body)
    assert resp.status_code == 200, resp.text
    assert stored.firma_png == _SIGNATURE
    assert stored.firma_signed_at == signed.firma_signed_at
    assert stored.firma_signed_by_name == "Firmatario Prova"


# --- the status gates batch generation -------------------------------------


@pytest.mark.parametrize("status", ["draft", "step_6", "in_progress"])
def test_a_survey_not_handed_in_blocks_the_batch_and_creates_no_document(status):
    """Everything else is in place, so the status alone is what refuses."""

    async def body(client, headers, ids, read_status):
        await _fill(ids[0])
        resp = await client.post(
            f"/api/v1/aziende/{ids[0]}/documents/batch",
            json={"tipi_documento": ["dvr_master"]},
            headers=headers,
        )
        async with _session() as s:
            rows = await s.execute(
                select(DocumentoGenerato.id).where(
                    DocumentoGenerato.azienda_id == ids[0]
                )
            )
            return resp, rows.all()

    resp, rows = _with_aziende([status], body)
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"] == (
        "Sopralluogo incompleto: Sopralluogo non completato o non firmato"
    )
    assert rows == []


@pytest.mark.parametrize("status", ["completed", "firmato", "in_revisione"])
def test_a_survey_handed_in_passes_the_batch_preconditions(status):
    """Asked of the helper, not the endpoint, so that nothing is queued."""

    async def body(client, headers, ids, read_status):
        from app.api.v1.documents import _check_batch_preconditions

        await _fill(ids[0])
        async with _session() as s:
            return await _check_batch_preconditions(ids[0], s)

    assert _with_aziende([status], body) == []


# --- a draft edit and the documents already finished -----------------------


def test_a_draft_edit_marks_only_the_finished_documents_as_out_of_date():
    async def body(client, headers, ids, read_status):
        from app.services.survey_snapshot import compute_survey_snapshot_hash

        async with _session() as s:
            current = await compute_survey_snapshot_hash(ids[0], s)
            for status in ("completed", "bozza", "pending"):
                s.add(
                    DocumentoGenerato(
                        azienda_id=ids[0],
                        tipo_documento="dvr_master",
                        status=status,
                        survey_snapshot_hash=current,
                    )
                )
            await s.commit()

        url = f"/api/v1/aziende/{ids[0]}/documents"
        before = await client.get(url, headers=headers)
        await client.put(
            f"/api/v1/aziende/{ids[0]}/survey/step/1",
            json={"data": {"attivita": "Attività cambiata"}},
            headers=headers,
        )
        return before, await client.get(url, headers=headers)

    before, after = _with_aziende(["in_revisione"], body)
    assert before.status_code == after.status_code == 200, after.text

    def stale(resp):
        return {doc["status"]: doc["stale_snapshot"] for doc in resp.json()}

    assert stale(before) == {"completed": False, "bozza": False, "pending": False}
    assert stale(after) == {"completed": True, "bozza": False, "pending": False}
