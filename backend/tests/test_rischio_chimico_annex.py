"""ALLEGATO_RISCHIO_CHIMICO: the scoring glue, who a scheda covers, the
classification table, the AI prompt's privacy boundary and the generated
document's content (N2O's model of 10.2026, WeTransfer of 2026-12-15)."""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.schemas.rischio_chimico import RischioChimicoSuggestion
from app.services.ai.rischio_chimico_suggester import (
    LavoroContesto,
    SostanzaContesto,
    build_context,
    sanitize_suggestion,
)
from app.services.document_generator import allegato_rischio_chimico as gen
from app.services.rischio_chimico_service import (
    DERIVED_FIELDS,
    missing_inputs,
    recompute,
)


def _row(**kw):
    base = {
        "id": uuid.uuid4(), "persona_id": None, "sostanza_id": None, "ambiente_id": None,
        "proprieta_fisiche": "Bassa Volatilità", "quantita_classe": "1 - 10 Kg",
        "tipologia_uso": "Uso controllato", "tipologia_controllo": "Aspirazione localizzata",
        "tempo_esposizione": "2 - 4 ore", "distanza_classe": "< 1 m",
        "via_cutanea_applicabile": True, "contatto_cutaneo": "Contatto discontinuo",
    }
    base.update(kw)
    return SimpleNamespace(**base)


# --- scoring glue -----------------------------------------------------------

def test_recompute_scores_a_complete_row():
    row = _row()
    assert recompute(row, ["H315"]) is True
    assert row.p_score == 2.5
    assert (row.d_ind, row.u_ind, row.c_ind, row.i_ind) == (3, 3, 2, 7)
    assert row.einal == 7 and row.rinal == 17.5
    assert row.ecute == 7 and row.rcute == 17.5
    assert row.rcum == pytest.approx(24.7487, abs=1e-3)
    assert (row.zona, row.livello_salute) == ("GIALLO", "Superiore")
    assert row.livello_sicurezza == "Basso"


def test_recompute_clears_results_when_inputs_are_missing():
    row = _row()
    recompute(row, ["H315"])
    row.tempo_esposizione = None
    assert recompute(row, ["H315"]) is False
    for field in DERIVED_FIELDS:
        assert getattr(row, field) in (None, False), field


def test_unknown_distance_takes_the_worst_case():
    # Spec §4 rule 3: never d = 0; unknown distance is < 1 m (d = 1).
    row = _row(distanza_classe=None)
    recompute(row, ["H315"])
    assert row.distanza_classe == "< 1 m"
    assert row.einal == row.i_ind


def test_dermal_route_needs_a_contact_level():
    assert missing_inputs(_row(contatto_cutaneo=None)) == ["contatto_cutaneo"]
    assert missing_inputs(_row(via_cutanea_applicabile=False, contatto_cutaneo=None)) == []


# --- who a scheda covers, and the classification table ---------------------

def _people():
    amb = SimpleNamespace(id=uuid.uuid4(), nome="Laboratorio")
    ddl = SimpleNamespace(id=uuid.uuid4(), nominativo="Anna Datore", mansione="Datore di lavoro",
                          ruolo_datore_lavoro=True, ambienti=[amb])
    op1 = SimpleNamespace(id=uuid.uuid4(), nominativo="Bruno Uno", mansione="Barbiere",
                          ruolo_datore_lavoro=False, ambienti=[amb])
    op2 = SimpleNamespace(id=uuid.uuid4(), nominativo="Carla Due", mansione="Impiegata",
                          ruolo_datore_lavoro=False, ambienti=[])
    return amb, ddl, op1, op2


def test_scope_of_a_scheda():
    amb, ddl, op1, op2 = _people()
    staff = [ddl, op1, op2]
    assert gen.exposed_workers(_row(), staff) == [op1, op2]          # everyone but the employer
    assert gen.exposed_workers(_row(ambiente_id=amb.id), staff) == [ddl, op1]
    assert gen.exposed_workers(_row(persona_id=ddl.id), staff) == [ddl]


def test_classification_rows_take_the_worst_level_and_name_all_products():
    _amb, ddl, op1, op2 = _people()
    s1 = SimpleNamespace(id=uuid.uuid4(), nome_prodotto="Cera", frasi_h=["H315"])
    s2 = SimpleNamespace(id=uuid.uuid4(), nome_prodotto="Spray", frasi_h=["H222", "H319"])
    rows = [_row(sostanza_id=s1.id), _row(sostanza_id=s2.id, tempo_esposizione="< 15 minuti",
                                          tipologia_controllo="Contenimento completo")]
    for r, s in zip(rows, (s1, s2)):
        recompute(r, s.frasi_h)
    out = gen.classification_rows(rows, [ddl, op1, op2], {s1.id: s1, s2.id: s2})
    assert [r[0] for r in out] == ["BRUNO UNO", "CARLA DUE"]
    assert out[0][2] == gen.TUTTE_LE_SOSTANZE
    assert out[0][3] == "SUPERIORE"      # Cera: Rcum 24.7, above the threshold
    assert out[0][4] == "NON BASSO"      # Spray: H319 / H222


def test_an_incomplete_scheda_is_flagged_not_counted():
    _amb, _ddl, op1, _op2 = _people()
    s1 = SimpleNamespace(id=uuid.uuid4(), nome_prodotto="Cera", frasi_h=["H315"])
    s2 = SimpleNamespace(id=uuid.uuid4(), nome_prodotto="Gel", frasi_h=[])
    done, todo = _row(sostanza_id=s1.id), _row(sostanza_id=s2.id, quantita_classe=None)
    recompute(done, s1.frasi_h)
    recompute(todo, s2.frasi_h)
    [row] = gen.classification_rows([done, todo], [op1], {s1.id: s1, s2.id: s2})
    assert row[3] == "SUPERIORE *"


# --- AI prompt: privacy and consistency ------------------------------------

def test_prompt_carries_no_person_data():
    # The value objects admit no name or codice fiscale field at all.
    with pytest.raises(ValidationError):
        LavoroContesto(mansione="Barbiere", nominativo="Mario Rossi")
    prompt = build_context(
        SostanzaContesto(nome_prodotto="Cera", frasi_h=["H315"], stato_miscela="Pasta"),
        LavoroContesto(mansione="Barbiere", ambiente_nome="Sala taglio", ambiente_tipo="laboratorio"),
    )
    assert "Barbiere" in prompt and "H315" in prompt
    assert "codice" not in prompt.lower()


def test_sanitize_keeps_the_dermal_route_consistent():
    base = {
        "proprieta_fisiche": "Solido - Nebbia", "quantita_classe": "< 0,1 Kg",
        "tipologia_uso": "Uso controllato", "tipologia_controllo": "Manipolazione diretta",
        "tempo_esposizione": "< 15 minuti", "distanza_classe": "< 1 m",
        "motivazione": "x", "confidence": 0.7,
    }
    off = sanitize_suggestion(RischioChimicoSuggestion(
        **base, via_cutanea_applicabile=True, contatto_cutaneo="Nessun contatto"))
    assert off.via_cutanea_applicabile is False
    on = sanitize_suggestion(RischioChimicoSuggestion(
        **base, via_cutanea_applicabile=False, contatto_cutaneo="Contatto esteso"))
    assert on.via_cutanea_applicabile is True


# --- the generated document --------------------------------------------------

def test_static_chapters_hold_no_client_data_from_the_model():
    """The model is a real client's assessment: only its static chapters are
    kept, and none of that client's identity may leak into the JSON."""
    text = gen.TESTI_PATH.read_text(encoding="utf-8").upper()
    for needle in ("SKINNY", "GALIZZI", "FAZIO", "BRUGHERIO", "MORARI", "LOVINO", "EF KOZMETIK"):
        assert needle not in text, needle
    chapters = gen.testi()
    assert set(chapters) == {
        "premessa", "modello_salute", "modello_sicurezza", "misure_generali",
        "immagazzinamento", "incompatibilita", "manutenzione",
    }
    assert "³" not in gen.TESTI_PATH.read_text(encoding="utf-8")
