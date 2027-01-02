"""The document editor's unsaved-version edits, kept in Postgres.

Each autosave sends only what changed (`PATCH /documenti/{id}/overrides`), and
the map lives in a JSONB column. SQLAlchemy does not see an in-place change of
a JSONB value, so an edit could be answered with 200 and never stored: these
tests read the row back in a new session.

The document is a two-paragraph .docx built here, not a generated one.

Needs a Postgres (DATABASE_URL); skipped otherwise, like the other DB tests.
"""

from __future__ import annotations

import io
import uuid

import pytest
from docx import Document
from sqlalchemy import select

from app.models.documento_generato import DocumentoGenerato
from tests.test_survey_step_api import _reachable, _with_aziende

pytestmark = pytest.mark.skipif(
    not _reachable(), reason="needs a reachable Postgres in DATABASE_URL"
)


def _docx() -> bytes:
    document = Document()
    document.add_paragraph("Paragrafo uno")
    document.add_paragraph("Paragrafo due")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _paragraphs(content: bytes) -> list[str]:
    return [p.text for p in Document(io.BytesIO(content)).paragraphs]


def _session():
    from app.db.session import async_session_factory

    return async_session_factory()


async def _add_document(azienda_id: uuid.UUID) -> uuid.UUID:
    async with _session() as s:
        doc = DocumentoGenerato(
            azienda_id=azienda_id,
            tipo_documento="dvr_master",
            versione=1,
            status="completed",
            file_name="prova_v1.docx",
            file_content=_docx(),
        )
        s.add(doc)
        await s.commit()
        return doc.id


async def _stored(document_id: uuid.UUID) -> DocumentoGenerato:
    async with _session() as s:
        return (
            await s.execute(
                select(DocumentoGenerato).where(DocumentoGenerato.id == document_id)
            )
        ).scalar_one()


def _patch_in_turn(*changes: dict):
    """Send each change as its own autosave; return the answers and the row."""

    async def body(client, headers, ids, read_status):
        document_id = await _add_document(ids[0])
        answers = [
            await client.patch(
                f"/api/v1/documenti/{document_id}/overrides",
                json={"set": change},
                headers=headers,
            )
            for change in changes
        ]
        return answers, await _stored(document_id)

    return _with_aziende(["firmato"], body)


def test_a_second_autosave_adds_to_the_first():
    answers, row = _patch_in_turn({"0": "Prima modifica"}, {"1": "Seconda modifica"})
    assert [a.status_code for a in answers] == [200, 200]
    expected = {"0": "Prima modifica", "1": "Seconda modifica"}
    assert answers[-1].json()["overrides"] == expected
    assert row.content_overrides == expected


def test_undoing_one_edit_keeps_the_others_and_undoing_all_leaves_none():
    _, row = _patch_in_turn({"0": "Prima", "1": "Seconda"}, {"0": None})
    assert row.content_overrides == {"1": "Seconda"}

    answers, row = _patch_in_turn({"0": "Prima"}, {"0": None})
    assert answers[-1].json()["overrides"] == {}
    assert row.content_overrides is None


def test_a_refused_autosave_leaves_the_stored_edits_alone():
    answers, row = _patch_in_turn(
        {"0": "Prima modifica"}, {"1": "Seconda", "non-valido": "x"}
    )
    assert [a.status_code for a in answers] == [200, 400]
    assert row.content_overrides == {"0": "Prima modifica"}


def test_saving_a_version_moves_the_edits_into_it_once():
    async def body(client, headers, ids, read_status):
        source_id = await _add_document(ids[0])
        await client.patch(
            f"/api/v1/documenti/{source_id}/overrides",
            json={"set": {"1": "Paragrafo corretto"}},
            headers=headers,
        )
        url = f"/api/v1/documenti/{source_id}/save-edited-version"
        saved = await client.post(url, headers=headers)
        again = await client.post(url, headers=headers)
        async with _session() as s:
            rows = (
                (
                    await s.execute(
                        select(DocumentoGenerato)
                        .where(DocumentoGenerato.azienda_id == ids[0])
                        .order_by(DocumentoGenerato.versione)
                    )
                )
                .scalars()
                .all()
            )
        return saved, again, rows

    saved, again, rows = _with_aziende(["firmato"], body)
    assert saved.status_code == 201, saved.text
    # Nothing is pending any more: a second click must not add a version.
    assert again.status_code == 409, again.text
    assert [row.versione for row in rows] == [1, 2]
    source, edited = rows
    assert source.content_overrides is None
    assert _paragraphs(source.file_content) == ["Paragrafo uno", "Paragrafo due"]
    assert edited.status == "completed"
    assert edited.content_overrides is None
    assert _paragraphs(edited.file_content) == ["Paragrafo uno", "Paragrafo corretto"]
