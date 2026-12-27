"""The stress annex prints one table per INAIL class with each indicator's
full wording (N2O feedback of 20 Oct 2026), and the backend catalogue that
supplies the wording matches the checklist the operator answered."""

import re
from pathlib import Path

from docx import Document

from app.services.document_generator.allegato_stress import (
    AREA_TITLES,
    _indicator_tables,
)
from app.services.stress_calculator import INDICATORS


def _texts(doc):
    return [p.text for p in doc.paragraphs if p.text.strip()]


def test_one_table_per_answered_class_with_full_text_and_score():
    doc = Document()
    _indicator_tables(doc, {"A.1": "DIMINUITO", "B1.1": "NO", "C4.1": "SI"})

    assert _texts(doc) == [AREA_TITLES["A"], AREA_TITLES["B1"], AREA_TITLES["C4"]]
    a, b1, c4 = doc.tables
    assert [c.text for c in a.rows[0].cells] == ["Indicatore", "Risposta", "Punteggio"]
    assert [c.text for c in a.rows[1].cells] == ["Indici infortunistici", "DIMINUITO", "0"]
    assert [c.text for c in b1.rows[1].cells] == ["Diffusione organigramma aziendale", "NO", "1"]
    # every indicator of the class is listed, unanswered ones with a dash
    assert len(c4.rows) - 1 == sum(1 for i in INDICATORS if i["area"] == "C4")
    assert c4.rows[1].cells[0].text.startswith("È presente")


def test_unknown_keys_are_kept_and_empty_answers_say_so():
    doc = Document()
    _indicator_tables(doc, {"legacy": "x"})
    assert _texts(doc) == ["Altre risposte registrate"]

    empty = Document()
    _indicator_tables(empty, {})
    assert _texts(empty) == ["Nessun dato registrato."]


def test_backend_catalogue_matches_the_checklist_wording():
    tsx = Path(__file__).resolve().parents[2] / "frontend/src/components/assessments/stress-checklist.tsx"
    if not tsx.exists():
        return
    front = dict(re.findall(r'id: "([^"]+)".*?text: "((?:[^"\\]|\\.)*)"', tsx.read_text()))
    assert {i["id"]: i["text"] for i in INDICATORS} == front
    assert set(AREA_TITLES) == {i["area"] for i in INDICATORS}
