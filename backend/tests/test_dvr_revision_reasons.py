"""The DVR's Storico revisioni lists every issue with the reason the operator
picked at generation (N2O feedback of 23 Dec 2026)."""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime

import pytest
from fastapi import HTTPException

from app.api.v1.documents import _validate_motivazione_revisione
from app.data.dvr_revisioni import MOTIVAZIONI_REVISIONE_DVR
from app.schemas.document import DocumentGenerateRequest
from app.services.document_generator.dvr_master import DVRMasterGenerator


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return self._rows


class _Db:
    def __init__(self, rows):
        self.rows = rows

    async def execute(self, _stmt):
        return _Result(self.rows)


def _history(rows, version, options=None):
    gen = DVRMasterGenerator(uuid.uuid4(), _Db(rows), options=options, version=version)
    return asyncio.run(gen._load_revision_history(version, datetime(2026, 12, 27)))


def test_first_issue_without_a_choice_is_an_emission():
    assert _history([], 1) == [["00", "Emissione", "27/12/2026"]]


def test_every_earlier_issue_is_listed_with_its_reason():
    rows = [
        (1, {"motivazione_revisione": "Emissione"}, datetime(2026, 3, 1), None),
        (2, None, None, datetime(2026, 6, 2)),  # issued before the choice existed
    ]
    assert _history(rows, 3, {"motivazione_revisione": "Revisione - Cambio RSPP"}) == [
        ["00", "Emissione", "01/03/2026"],
        ["01", "Aggiornamento ex art. 29 c.3", "02/06/2026"],
        ["02", "Revisione - Cambio RSPP", "27/12/2026"],
    ]


def test_no_session_means_only_the_current_issue():
    gen = DVRMasterGenerator(uuid.uuid4(), None, version=2)
    rows = asyncio.run(gen._load_revision_history(2, datetime(2026, 12, 27)))
    assert rows == [["01", "Aggiornamento ex art. 29 c.3", "27/12/2026"]]


def test_list_is_n2o_s_twelve_reasons():
    assert len(MOTIVAZIONI_REVISIONE_DVR) == 12
    assert MOTIVAZIONI_REVISIONE_DVR[0] == "Emissione"


@pytest.mark.parametrize("tipo", ["DVR_MASTER", "dvr_master"])
def test_a_listed_reason_is_accepted_for_the_dvr(tipo):
    body = DocumentGenerateRequest(
        tipo_documento=tipo, options={"motivazione_revisione": MOTIVAZIONI_REVISIONE_DVR[6]}
    )
    _validate_motivazione_revisione(body)


def test_an_unlisted_reason_or_another_document_is_refused():
    with pytest.raises(HTTPException) as bad:
        _validate_motivazione_revisione(
            DocumentGenerateRequest(tipo_documento="DVR_MASTER", options={"motivazione_revisione": "Boh"})
        )
    assert bad.value.status_code == 422
    with pytest.raises(HTTPException):
        _validate_motivazione_revisione(
            DocumentGenerateRequest(tipo_documento="ALLEGATO_MMC", options={"motivazione_revisione": "Emissione"})
        )
    _validate_motivazione_revisione(DocumentGenerateRequest(tipo_documento="ALLEGATO_MMC"))


def test_frontend_list_matches_the_backend_one():
    import re
    from pathlib import Path

    ts = Path(__file__).resolve().parents[2] / "frontend/src/components/documents/dvr-revision-reasons.ts"
    if not ts.exists():
        return
    assert re.findall(r'^\s+"([^"]+)",$', ts.read_text(), re.M) == MOTIVAZIONI_REVISIONE_DVR
