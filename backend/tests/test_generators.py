"""Integration test: every generator produces a valid .docx for Acme fixture.

This reuses scripts/verify_all_generators.py which monkey-patches the DB
loaders to run without a live Postgres. Under real deployment, generators
would run via Celery with the actual DB.
"""

import asyncio
import hashlib
import importlib
import os
import re
import sys
import zipfile
from pathlib import Path

import pytest
from docx import Document
from docx.oxml.ns import qn


BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))
sys.path.insert(0, str(BACKEND_ROOT / "scripts"))

from app.services.document_generator import design  # noqa: E402
from app.services.document_generator.docx_utils import (  # noqa: E402
    BRAND_NAVY_HEX,
    BRAND_SURFACE_HEX,
    BRAND_TABLE_HEADER_HEX,
    DEFERRED_ASSESSMENT_FILL,
    FONT_FAMILY,
    RISK_COLORS,
    TYPE_SCALE,
)


def _load_verify():
    spec = importlib.util.spec_from_file_location(
        "verify_all_generators",
        str(BACKEND_ROOT / "scripts" / "verify_all_generators.py"),
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _document_text(path: str) -> str:
    """Return all visible DOCX text, including tables and headers/footers."""
    doc = Document(path)
    chunks = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            chunks.extend(cell.text for cell in row.cells)
    for section in doc.sections:
        for part in (section.header, section.footer):
            chunks.extend(p.text for p in part.paragraphs)
            for table in part.tables:
                for row in table.rows:
                    chunks.extend(cell.text for cell in row.cells)
    return "\n".join(chunks)


def _find_table(doc: Document, expected_header: tuple[str, ...]):
    for table in doc.tables:
        if not table.rows:
            continue
        header = tuple(cell.text.strip() for cell in table.rows[0].cells)
        if header == expected_header:
            return table
    return None


def _body_index(doc: Document, element) -> int:
    return list(doc.element.body.iterchildren()).index(element)


def _paragraph_with_text(doc: Document, marker: str):
    return next(paragraph for paragraph in doc.paragraphs if marker in paragraph.text)


def _paragraph_with_text_after(doc: Document, marker: str, element):
    element_index = _body_index(doc, element)
    return next(
        paragraph
        for paragraph in doc.paragraphs
        if marker in paragraph.text and _body_index(doc, paragraph._p) > element_index
    )


def _generate_duvri(module, fixture, output_dir: Path) -> tuple[Document, str]:
    with module.patched_generators(fixture, str(output_dir)):
        ok, path, message = asyncio.run(module.run_one("DUVRI", fixture["azienda"].id))
    assert ok, message
    return Document(path), path


def _all_key_value_pairs(doc: Document) -> dict[str, str]:
    pairs: dict[str, str] = {}
    for table in doc.tables:
        for row in table.rows:
            if len(row.cells) == 2:
                key = row.cells[0].text.strip()
                if key:
                    pairs[key] = row.cells[1].text.strip()
    return pairs


@pytest.fixture(scope="module")
def generated_outputs(tmp_path_factory):
    out = tmp_path_factory.mktemp("gen_out")
    module = _load_verify()
    fixture = module.build_fixture()

    from app.services.document_generator.dispatcher import ALL_DOCUMENT_TYPES

    results = {}

    async def run_all():
        for tipo in ALL_DOCUMENT_TYPES:
            try:
                ok, path, msg = await module.run_one(tipo, fixture["azienda"].id)
                results[tipo] = (ok, path, msg)
            except Exception as e:
                results[tipo] = (False, "", str(e))

    # The tests read the files; the fakes go once they are written.
    with module.patched_generators(fixture, str(out)):
        asyncio.run(run_all())
    return results


def test_all_18_generators_pass(generated_outputs):
    failed = {k: v for k, v in generated_outputs.items() if not v[0]}
    assert not failed, f"Failed generators: {failed}"
    assert len(generated_outputs) == 18


def test_dvr_master_has_acme_name(generated_outputs):
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)
    full_text = "\n".join(p.text for p in doc.paragraphs)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                full_text += "\n" + cell.text
    assert "ACME" in full_text.upper()


def test_duvri_renders_current_equipment_without_legacy_donor_equipment(
    generated_outputs,
):
    ok, path, _ = generated_outputs["DUVRI"]
    assert ok and path
    doc = Document(path)
    text = _document_text(path)

    company_equipment = _find_table(
        doc, ("Attrezzatura del committente", "Ambiente")
    )
    assert company_equipment is not None
    company_rows = [
        tuple(cell.text.strip() for cell in row.cells)
        for row in company_equipment.rows[1:]
    ]
    assert company_rows == [
        ("Carrello elevatore", "Magazzino"),
        ("Fresatrice CNC", "Officina meccanica"),
        ("Tornio parallelo CNC", "Officina meccanica"),
        ("Postazione VDT", "Uffici amministrativi e tecnici"),
    ]

    contractor_equipment = _find_table(doc, ("Tipo", "Descrizione"))
    assert contractor_equipment is not None
    assert [
        tuple(cell.text.strip() for cell in row.cells)
        for row in contractor_equipment.rows[1:]
    ] == [("Pulizia ordinaria", "Lavasciuga pavimenti")]

    for donor_text in (
        "RECOM",
        "Carrello elevatore (muletto)",
        "Transpallet elettrico",
        "Lavatrice ad uso operativo",
        "Sabbiatrice",
        "Forno per lavorazioni",
    ):
        assert donor_text not in text
    assert text.count("Carrello elevatore") == 1


def test_duvri_places_current_equipment_in_legacy_section_with_cross_references(
    generated_outputs,
):
    ok, path, _ = generated_outputs["DUVRI"]
    assert ok and path
    doc = Document(path)
    text = _document_text(path)
    company_equipment = _find_table(
        doc, ("Attrezzatura del committente", "Ambiente")
    )
    assert company_equipment is not None

    introduction = _paragraph_with_text(
        doc,
        "si riporta di seguito l’elenco delle attrezzature di lavoro",
    )
    emergency = _paragraph_with_text_after(
        doc,
        "Soggetti di riferimento per la gestione delle emergenze",
        introduction._p,
    )
    assert (
        _body_index(doc, introduction._p)
        < _body_index(doc, company_equipment._element)
        < _body_index(doc, emergency._p)
    )

    for cross_reference in (
        "Le date e le attività di ciascun appalto sono riportate nelle relative sezioni in calce al presente documento.",
        "Le attrezzature e le attività dell’appaltatore, con le relative interferenze, sono riportate nelle sezioni dedicate ai singoli appalti in calce al presente documento.",
        "Le misure di coordinamento applicabili sono riportate, per ciascun appalto, nella sezione Interferenze identificate in calce al presente documento.",
    ):
        assert cross_reference in text

    measures_heading = _paragraph_with_text(doc, "MISURE DI PREVENZIONE")
    measures_reference = _paragraph_with_text(
        doc,
        "Le misure di coordinamento applicabili sono riportate",
    )
    assert _body_index(doc, measures_heading._p) < _body_index(
        doc, measures_reference._p
    )


def test_duvri_places_empty_inventory_fallback_in_legacy_equipment_section(
    tmp_path,
):
    module = _load_verify()
    fixture = module.build_fixture()
    fixture["attrezzature"] = []
    doc, path = _generate_duvri(module, fixture, tmp_path)
    text = _document_text(path)

    fallback = _paragraph_with_text(
        doc,
        "Nessuna attrezzatura registrata nel Rischio Master.",
    )
    introduction = _paragraph_with_text(
        doc,
        "si riporta di seguito l’elenco delle attrezzature di lavoro",
    )
    emergency = _paragraph_with_text_after(
        doc,
        "Soggetti di riferimento per la gestione delle emergenze",
        introduction._p,
    )
    assert (
        _body_index(doc, introduction._p)
        < _body_index(doc, fallback._p)
        < _body_index(doc, emergency._p)
    )
    assert _find_table(doc, ("Attrezzatura del committente", "Ambiente")) is None
    assert text.count("Nessuna attrezzatura registrata nel Rischio Master.") == 1


def test_duvri_normalizes_environments_and_preserves_stably_ordered_duplicates(
    tmp_path,
):
    module = _load_verify()
    fixture = module.build_fixture()
    fixture["ambienti"] = [
        module.mk(id="warehouse", nome="  Magazzino   Nord  "),
        module.mk(id="blank-environment", nome="   "),
    ]
    fixture["attrezzature"] = [
        module.mk(id="equipment-5", ambiente_id="warehouse", descrizione=" Trapano "),
        module.mk(id="equipment-2", ambiente_id="missing", descrizione=" Generatore "),
        module.mk(id="equipment-4", ambiente_id="warehouse", descrizione="Trapano"),
        module.mk(id="equipment-1", ambiente_id="blank-environment", descrizione=" Avvitatore "),
        module.mk(id="equipment-3", ambiente_id="warehouse", descrizione=" Fresatrice "),
        module.mk(id="equipment-ignored", ambiente_id="warehouse", descrizione="   "),
    ]
    doc, _ = _generate_duvri(module, fixture, tmp_path)
    company_equipment = _find_table(
        doc, ("Attrezzatura del committente", "Ambiente")
    )
    assert company_equipment is not None

    assert [
        tuple(cell.text.strip() for cell in row.cells)
        for row in company_equipment.rows[1:]
    ] == [
        ("Avvitatore", "Ambiente non disponibile"),
        ("Generatore", "Ambiente non disponibile"),
        ("Fresatrice", "Magazzino Nord"),
        ("Trapano", "Magazzino Nord"),
        ("Trapano", "Magazzino Nord"),
    ]


def test_haccp_forms_produces_zip(generated_outputs):
    ok, path, _ = generated_outputs["HACCP_FORMS"]
    assert ok and path.endswith(".zip")
    assert zipfile.is_zipfile(path)
    with zipfile.ZipFile(path) as z:
        # Index + 16 forms = 17 entries
        assert len(z.namelist()) >= 16


def test_pos_has_significant_content(generated_outputs):
    """POS is the most complex document — should have many tables."""
    ok, path, _ = generated_outputs["POS"]
    assert ok and path
    doc = Document(path)
    assert len(doc.tables) >= 5


def test_biologico_all_three_variants_generate(generated_outputs):
    for key in ("ALLEGATO_BIOLOGICO_ALIMENTARE", "ALLEGATO_BIOLOGICO_ASILO", "ALLEGATO_BIOLOGICO_DENTISTI"):
        ok, path, _ = generated_outputs[key]
        assert ok and path.endswith(".docx"), f"{key} failed"


def test_fire_renders_current_pi_meaning_and_modeled_hydrants(generated_outputs):
    ok, path, _ = generated_outputs["ALLEGATO_INCENDIO"]
    assert ok and path
    doc = Document(path)
    text = _document_text(path)

    assert "Propagazione dell'incendio" in text
    assert "Presenza di persone e loro esodo" not in text

    header = (
        "Ambiente", "INF", "SI", "PI", "Totale", "Livello",
        "Uscite", "Estintori", "Idranti",
    )
    table = _find_table(doc, header)
    assert table is not None, "fire environment table must expose modeled hydrants"
    rows = [tuple(cell.text.strip() for cell in row.cells) for row in table.rows[1:]]
    assert (
        "Officina meccanica", "3", "3", "2", "8", "ALTO", "2", "4", "2"
    ) in rows


@pytest.mark.parametrize(
    ("tipo", "header", "column"),
    [
        ("ALLEGATO_INCENDIO", ("Ambiente", "INF", "SI", "PI", "Totale", "Livello", "Uscite", "Estintori", "Idranti"), 5),
        ("ALLEGATO_STRESS", ("Area", "Punteggio grezzo", "Convertito", "Livello parziale"), 3),
    ],
)
def test_level_columns_without_colours_stay_centred(generated_outputs, tipo, header, column):
    """Final review M-3: a cell is no longer centred for spelling a risk
    level, so the level columns that take no level colour are centred as
    columns, whatever their cells hold."""
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    ok, path, _ = generated_outputs[tipo]
    assert ok and path
    table = _find_table(Document(path), header)
    assert table is not None and len(table.rows) > 1
    alignments = {row.cells[column].paragraphs[0].alignment for row in table.rows[1:]}
    assert alignments == {WD_ALIGN_PARAGRAPH.CENTER}


def test_fire_training_and_drill_text_uses_supported_cadence(generated_outputs):
    ok, path, _ = generated_outputs["ALLEGATO_INCENDIO"]
    assert ok and path
    text = _document_text(path)

    assert "aggiornamento almeno quinquennale" in text
    assert "aggiornamento triennale" not in text
    assert "D.M. 02/09/2021 art. 6" not in text
    assert "cadenza almeno annuale" in text
    assert "Allegato I, punto 1.3" in text


def test_fire_does_not_claim_a_drill_cadence_for_small_employer(tmp_path):
    module = _load_verify()
    fixture = module.build_fixture()
    fixture["azienda"].numero_dipendenti_dichiarati = 4
    fixture["persone"] = fixture["persone"][:4]

    with module.patched_generators(fixture, str(tmp_path)):
        ok, path, msg = asyncio.run(
            module.run_one("ALLEGATO_INCENDIO", fixture["azienda"].id)
        )
    assert ok, msg
    text = _document_text(path)

    assert "cadenza almeno annuale" not in text
    assert "Esercitazione antincendio almeno annuale" not in text
    assert "Esercitazione antincendio semestrale" not in text
    assert "verificata in base all'applicabilità" in text


def test_fire_does_not_count_registered_consultants_as_declared_workers(tmp_path):
    module = _load_verify()
    fixture = module.build_fixture()
    fixture["azienda"].numero_dipendenti_dichiarati = None
    fixture["persone"] = [
        module.mk(
            nominativo=f"Consulente esterno {index}",
            is_esterno=True,
            ruolo_rspp=index == 0,
            ruolo_medico_competente=index == 1,
        )
        for index in range(10)
    ]

    with module.patched_generators(fixture, str(tmp_path)):
        ok, path, msg = asyncio.run(
            module.run_one("ALLEGATO_INCENDIO", fixture["azienda"].id)
        )
    assert ok, msg
    text = _document_text(path)

    assert "cadenza almeno annuale" not in text
    assert "verificata in base all'applicabilità" in text


def test_pee_azienda_renders_existing_workforce_data_with_exact_labels(
    generated_outputs,
):
    ok, path, _ = generated_outputs["PEE_AZIENDA"]
    assert ok and path
    pairs = _all_key_value_pairs(Document(path))

    assert pairs["Orario di lavoro dichiarato"] == "Lun-Ven 08:00-17:00"
    assert pairs["Lavoratori dichiarati dall'azienda"] == "37"
    assert pairs["Persone registrate nel DVR"] == "5"
    assert "Affollamento massimo" not in pairs
    assert "Occupazione massima" not in pairs


def test_pee_azienda_uses_only_the_configured_drill_frequency(generated_outputs):
    ok, path, _ = generated_outputs["PEE_AZIENDA"]
    assert ok and path
    doc = Document(path)
    pairs = _all_key_value_pairs(doc)
    text = _document_text(path)

    assert pairs["Frequenza prove"] == "semestrale"
    assert "Le prove di evacuazione seguono la frequenza configurata: semestrale." in text
    assert "Prove di evacuazione con cadenza almeno annuale" not in text


def test_pee_azienda_point_a_renders_configured_alarm_type(generated_outputs):
    """Incendio and evacuazione generale point A carry the configured alarm.

    The fixture configures tipologia_allarme="Tromba da stadio"; the standard
    hardcoded wording must be gone.
    """
    ok, path, _ = generated_outputs["PEE_AZIENDA"]
    assert ok and path
    text = _document_text(path)

    assert (
        "attiva l'allarme antincendio previsto dal piano (Tromba da stadio)" in text
    )
    assert (
        "All'attivazione del segnale di evacuazione generale (Tromba da stadio)"
        in text
    )
    assert "{tipologia_allarme}" not in text
    assert "pulsante manuale o segnale acustico" not in text

    pairs = _all_key_value_pairs(Document(path))
    assert pairs["Tipologia di allarme"] == "Tromba da stadio"


def test_pee_azienda_emergency_numbers_render_as_nue_112(generated_outputs):
    """Legacy 115/118 entries render as 112; internal numbers untouched."""
    ok, path, _ = generated_outputs["PEE_AZIENDA"]
    assert ok and path
    doc = Document(path)

    table = _find_table(doc, ("Ente/Ruolo", "Numero"))
    assert table is not None
    numbers = {
        row.cells[0].text.strip(): row.cells[1].text.strip()
        for row in table.rows[1:]
    }
    assert numbers["Vigili del Fuoco"] == "112"
    assert numbers["Emergenza sanitaria"] == "112"
    assert numbers["Referente aziendale"] == "0521 456789"

    text = _document_text(path)
    assert (
        "Tutte le chiamate di soccorso confluiscono nel Numero Unico di "
        "Emergenza (NUE) 112." in text
    )
    # No stray legacy emergency numbers in the generated scenario section.
    section = text[
        text.index("Procedure di emergenza per scenario"):
        text.index("Formazione e prove di evacuazione")
    ]
    assert not re.search(r"\b(113|115|118)\b", section)


def test_pee_comune_defaults_alarm_and_uses_nue(generated_outputs):
    ok, path, _ = generated_outputs["PEE_COMUNE"]
    assert ok and path
    text = _document_text(path)

    # No tipologia configured on the comune fixture → prefilled default.
    assert "In caso di attivazione dell'allarme generale dell'edificio (Sirena)" in text

    pairs = _all_key_value_pairs(Document(path))
    assert pairs["Tipologia di allarme"] == "Sirena"
    assert pairs["Numero Unico di Emergenza (NUE)"] == "112"


def test_pee_azienda_scrubs_donor_collection_point(generated_outputs):
    ok, path, _ = generated_outputs["PEE_AZIENDA"]
    assert ok and path
    doc = Document(path)
    text = _document_text(path)

    assert "Parcheggio del polo commerciale" not in text
    assert "Piazzale ingresso" in text

    start = next(
        index
        for index, paragraph in enumerate(doc.paragraphs)
        if "Raggiungere il punto di raccolta esterno (Piazzale ingresso)"
        in paragraph.text
    )
    end = next(
        index
        for index, paragraph in enumerate(doc.paragraphs[start + 1 :], start + 1)
        if "Il punto di raccolta del personale evacuato sarà il Piazzale ingresso"
        in paragraph.text
    )
    assert not any(
        paragraph._p.xpath(".//w:drawing")
        for paragraph in doc.paragraphs[start + 1 : end]
    ), "donor collection-point images must not remain in the configured output"
    assert all(
        paragraph.text.strip() for paragraph in doc.paragraphs[start + 1 : end]
    ), "removing donor media must not leave its image-spacer paragraphs behind"
    assert "come illustrato sopra" not in text

    template_doc = Document(
        BACKEND_ROOT.parent
        / "templates"
        / "PIANO GESTIONE EMERGENZE - AZIENDA.docx"
    )
    template_start = next(
        index
        for index, paragraph in enumerate(template_doc.paragraphs)
        if "Raggiungere il punto di raccolta esterno " in paragraph.text
        and "Parcheggio del polo commerciale" in paragraph.text
    )
    template_end = next(
        index
        for index, paragraph in enumerate(
            template_doc.paragraphs[template_start + 1 :], template_start + 1
        )
        if "Il punto di raccolta del personale evacuato sarà" in paragraph.text
        and "Parcheggio del polo commerciale" in paragraph.text
    )
    donor_relationship_ids = {
        relationship_id
        for paragraph in template_doc.paragraphs[template_start + 1 : template_end]
        for relationship_id in paragraph._p.xpath(".//a:blip/@r:embed")
    }
    assert len(donor_relationship_ids) == 2
    donor_media_hashes = {
        hashlib.sha256(
            template_doc.part.related_parts[relationship_id].blob
        ).hexdigest()
        for relationship_id in donor_relationship_ids
    }

    with zipfile.ZipFile(path) as archive:
        document_xml = archive.read("word/document.xml").decode("utf-8")
        generated_media_hashes = {
            hashlib.sha256(archive.read(name)).hexdigest()
            for name in archive.namelist()
            if name.startswith("word/media/")
        }
    assert "stampa discount" not in document_xml.casefold()
    assert donor_media_hashes.isdisjoint(generated_media_hashes)


def test_biologico_renders_all_already_stored_assessment_content(
    generated_outputs,
):
    ok, path, _ = generated_outputs["ALLEGATO_BIOLOGICO_ALIMENTARE"]
    assert ok and path
    text = _document_text(path)

    expected_values = (
        "Salmonella spp.",
        "ingestione",
        "Salmonellosi",
        "Catena del freddo ≤ 4°C",
        "Guanti monouso",
        "Sorveglianza annuale.",
        "Corso HACCP base.",
        "AL.01",
        "NO",
        "AL.02",
        "SI",
        "Verificare lavaggio mani e formazione del turno serale.",
    )
    missing = [value for value in expected_values if value not in text]
    assert not missing, f"biological annex omitted stored values: {missing}"


def test_biologico_describes_title_x_and_annex_xlvi_accurately(
    generated_outputs,
):
    ok, path, _ = generated_outputs["ALLEGATO_BIOLOGICO_ALIMENTARE"]
    assert ok and path
    text = _document_text(path)

    assert "Il Titolo X classifica gli agenti biologici in quattro gruppi" in text
    assert "l'Allegato XLVI elenca gli agenti dei gruppi 2, 3 e 4" in text
    assert "gruppi da 1 a 4 dell'Allegato XLVI" not in text


def test_biological_sections_remain_isolated_from_fire_and_pee(generated_outputs):
    bio_path = generated_outputs["ALLEGATO_BIOLOGICO_ALIMENTARE"][1]
    unique_headings = (
        "Esiti checklist rischio biologico",
        "Note valutazione biologica",
    )
    bio_text = _document_text(bio_path)
    for heading in unique_headings:
        assert heading in bio_text

    for key in ("ALLEGATO_INCENDIO", "PEE_AZIENDA", "PEE_COMUNE"):
        text = _document_text(generated_outputs[key][1])
        leaked = [heading for heading in unique_headings if heading in text]
        assert not leaked, f"{key} contains biological-only sections: {leaked}"


def test_vdt_emits_full_template_sections(generated_outputs):
    """Allegato VDT must emit every template section, not just a header +
    summary. The audit on 2026-04-29 caught the pre-rewrite generator only
    producing a few sections; this guards against regression to that state.
    """
    ok, path, _ = generated_outputs["ALLEGATO_VDT"]
    assert ok and path.endswith(".docx")
    doc = Document(path)

    headings = [
        p.text.strip() for p in doc.paragraphs
        if p.style.name.startswith("Heading") and p.text.strip()
    ]
    required = [
        "Indice",
        "Introduzione",
        "Anagrafica Aziendale",
        # Client feedback 2026-08: the Dati Occupazionali section became the
        # DVR-Master-style employee organigramma, always rendered.
        "Organigramma Dipendenti",
        "Organizzazione Aziendale della Sicurezza",
        "Principali fattori di rischio",
        "La postazione di lavoro",
        "Elenco postazioni VDT",
        "Tavole di Valutazione del Rischio VDT",
        "Quadro sinottico di esposizione",
        "Misure di prevenzione",
        "Programma di Attuazione delle Misure di Prevenzione",
        "Dichiarazione del Datore di Lavoro",
        "Firme",
    ]
    missing = [r for r in required if r not in headings]
    assert not missing, f"Allegato VDT missing sections: {missing}"


def test_vdt_quadro_sinottico_emits_classification(generated_outputs):
    """The quadro sinottico must show one row PER WORKER with the hours
    summed across all their postazioni and the Esposto/Non Esposto
    classification computed on that total (client feedback 2026-08) —
    that's the per-worker summary the medico competente reads first.
    """
    ok, path, _ = generated_outputs["ALLEGATO_VDT"]
    assert ok and path
    doc = Document(path)

    sinottico_header = (
        "Nominativo",
        "Mansione",
        "Postazioni utilizzate",
        "Ore totali (h/sett)",
        "Rischio VDT",
    )
    matched = False
    for t in doc.tables:
        if not t.rows:
            continue
        header = tuple(c.text.strip() for c in t.rows[0].cells)
        if header == sinottico_header:
            matched = True
            assert len(t.rows) >= 2, "quadro sinottico has no data rows"
            risk_col = {row.cells[4].text.strip() for row in t.rows[1:]}
            assert risk_col & {"Esposto", "Non Esposto"}, (
                f"quadro sinottico Rischio VDT col missing classification: {risk_col}"
            )
            break
    assert matched, "VDT quadro sinottico table not found"


def test_dvr_total_table_count_hits_template_parity(generated_outputs):
    """US-2.8 AC1: DVR .docx emits enough tables to match the master template
    (Pre-Parte I + Parte I + II + III + IV).

    For the 6-env Acme fixture: 3 pre + 15 Parte I + 5 Parte II +
    (1 azienda + 6 envs × (identity + addetti + checklist + 2 cat)) +
    3 Parte IV = 57 tables. Real clients with richer per-env risk data
    climb toward the template's 111 organically.
    """
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)
    count = len(doc.tables)
    assert count >= 50, (
        f"DVR Master emitted only {count} tables; expected ≥50 for the "
        f"Acme fixture. Regression in Parte I/II/III/IV parity."
    )


def test_dvr_parte_i_has_anagrafica_and_hazard_library(generated_outputs):
    """US-2.8 AC1: Parte I must emit the anagrafica block, single-role title
    tables, and the 3-group static hazard library (Tables 4, 6–9, 15–17)."""
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)

    headers_seen = []
    for table in doc.tables:
        if not table.rows:
            continue
        header_cells = [cell.text.strip() for cell in table.rows[0].cells]
        headers_seen.append(tuple(header_cells))

    assert ("Datore di Lavoro",) in headers_seen, (
        "missing single-role Datore di Lavoro table (Template Table 6)"
    )
    assert ("Responsabile del Servizio di Prevenzione e Protezione",) in headers_seen, (
        "missing RSPP title table (Template Table 7)"
    )
    assert ("Rappresentante dei Lavoratori per la Sicurezza",) in headers_seen, (
        "missing RLS title table (Template Table 8)"
    )

    macro_headers = {"Rischi per la Sicurezza", "Rischi per la Salute", "Rischi Trasversali"}
    static_library_headers = [
        h for h in headers_seen
        if len(h) == 2 and h[1] in macro_headers and h[0] == "Categoria"
    ]
    assert len(static_library_headers) == 3, (
        f"expected 3 static hazard-library tables (Templates 15/16/17), "
        f"got {len(static_library_headers)}"
    )


def test_dvr_parte_ii_has_definizioni_and_criteria(generated_outputs):
    """US-2.8 AC1: Parte II must emit the Definizioni glossary and full
    P/D criteria tables (Templates 19, 21, 22)."""
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)

    found_definizioni = False
    found_prob = False
    found_danno = False
    for table in doc.tables:
        if not table.rows:
            continue
        header_cells = tuple(cell.text.strip() for cell in table.rows[0].cells)
        if header_cells == ("Termine", "Definizione"):
            found_definizioni = len(table.rows) >= 10
        if header_cells == ("P", "Livello", "Criteri"):
            found_prob = True
        if header_cells == ("D", "Livello", "Criteri"):
            found_danno = True

    assert found_definizioni, "missing Definizioni glossary (Template Table 19) with ≥10 rows"
    assert found_prob, "missing Scala di Probabilita with criteri column (Template Table 21)"
    assert found_danno, "missing Scala del Danno with criteri column (Template Table 22)"


def test_dvr_parte_iv_has_signature_table(generated_outputs):
    """US-2.8 AC1: Parte IV emits the improvement program grid and the
    signature block as a real table (Templates 109, 110), in the shape of
    N2O's model: a 4-column programme and a 2×2 signature grid."""
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)

    found_program = False
    for table in doc.tables:
        if not table.rows:
            continue
        header_cells = [cell.text.strip() for cell in table.rows[0].cells]
        if header_cells == [
            "Misura di Miglioramento",
            "Risorse",
            "Responsabile",
            "Priorità",
        ]:
            found_program = True
            break
    assert found_program, (
        "missing improvement-program grid (Template Table 109)"
    )

    signature_match = False
    for table in doc.tables:
        if len(table.rows) != 6 or len(table.rows[0].cells) != 2:
            continue
        roles = [cell.text for row in (table.rows[0], table.rows[3]) for cell in row.cells]
        if roles == ["Datore di Lavoro", "Responsabile del S.P.P.", "Medico Competente", "RLS"]:
            signature_match = True
            break
    assert signature_match, (
        "missing 2×2 signature grid (Template Table 110)"
    )


def test_dvr_parte_iii_env_block_structure(generated_outputs):
    """US-2.8 AC1: each environment in Parte III emits the full template block.

    Expected per env: 1 identity table (Table 24), 1 addetti table (Table 25),
    1 SI/NO risk-category checklist (Table 26), plus 1 per-category 5-col risk
    table for every applicable macro-category. The Acme fixture has 6 envs
    each with 2 applicable risk categories → at least 6 × (3 + 2) = 30
    template-shaped tables in Parte III alone.

    Part III opens once on its divider ("IDENTIFICAZIONE DELL'AMBIENTE DI
    LAVORO E DEGLI ADDETTI", N2O's model); each environment then has its
    risk-factor sub-title.
    """
    ok, path, _ = generated_outputs["DVR_MASTER"]
    assert ok and path
    doc = Document(path)

    headings = [
        p.text for p in doc.paragraphs
        if p.style.name.startswith("Heading")
    ]
    assert headings.count(
        "IDENTIFICAZIONE DELL'AMBIENTE DI LAVORO E DEGLI ADDETTI"
    ) == 1
    env_identity_headers = [
        h for h in headings
        if h.startswith("Identificazione dei Fattori di Rischio — ")
    ]
    assert len(env_identity_headers) == 6, (
        f"expected one risk-factor sub-title per Acme env (6), "
        f"got {len(env_identity_headers)}: {env_identity_headers}"
    )

    si_no_tables = 0
    macro_label_set = {"Rischi per la Sicurezza", "Rischi per la Salute", "Rischi Trasversali"}
    for table in doc.tables:
        cell_texts = {cell.text.strip() for row in table.rows for cell in row.cells}
        if macro_label_set.issubset(cell_texts) and "Applicabile" in cell_texts:
            si_no_tables += 1
    assert si_no_tables == 6, (
        f"expected one SI/NO risk-category checklist per env (6), "
        f"got {si_no_tables}"
    )

    # Template Tables 27-33 column structure (DVR_TEMPLATE_MAPPING.md
    # "Risk assessment table column structure"). The index column label must
    # match the N2O template's own table header ordering — the template uses
    # "I = P + 2*D" in its risk tables and "I = 2*D + P" in its methodology
    # prose, and the generated DVR reproduces both. 7937654 collapsed the
    # header to the prose form; this pins it back to the template's.
    risk_table_header = [
        "PERICOLO",
        "CONDIZIONI DI IMPIEGO O DI ESPOSIZIONE",
        "RISCHIO",
        "MISURE DI PREVENZIONE E PROTEZIONE ATTUATE E DPI",
        "I = P + 2*D",
    ]
    category_headers_seen = 0
    for table in doc.tables:
        if not table.rows:
            continue
        header_texts = [cell.text.strip() for cell in table.rows[0].cells]
        if header_texts == risk_table_header:
            category_headers_seen += 1
    assert category_headers_seen >= 12, (
        f"expected ≥12 per-category risk tables (6 envs × 2 cats), "
        f"got {category_headers_seen}"
    )


# ---------------------------------------------------------------------------
# Design kit adoption (spec 2026-11-10 §4.4)
# ---------------------------------------------------------------------------

# The eight attachments built in code: cover, tables, notes and back cover all
# come from the design kit.
CODE_BUILT_ATTACHMENTS = (
    "ALLEGATO_MMC",
    "ALLEGATO_VDT",
    "ALLEGATO_MICROCLIMA",
    "ALLEGATO_MICROCLIMA_SEVERO",
    "ALLEGATO_BIOLOGICO_ALIMENTARE",
    "ALLEGATO_BIOLOGICO_ASILO",
    "ALLEGATO_BIOLOGICO_DENTISTI",
    "ALLEGATO_RISCHIO_CHIMICO",
)
# N2O's per-attachment covers of 2026-12-15 (design.TITLED_COVERS).
ATTACHMENT_COVERS = {
    "ALLEGATO_MMC": "cover_mmc",
    "ALLEGATO_VDT": "cover_vdt",
    "ALLEGATO_MICROCLIMA": "cover_microclima",
    "ALLEGATO_MICROCLIMA_SEVERO": "cover_microclima",
    "ALLEGATO_BIOLOGICO_ALIMENTARE": "cover_biologico",
    "ALLEGATO_BIOLOGICO_ASILO": "cover_biologico",
    "ALLEGATO_BIOLOGICO_DENTISTI": "cover_biologico",
    "ALLEGATO_RISCHIO_CHIMICO": "cover_chimico",
}

_FONT_SLOTS = ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs")
_THEME_FONT_SLOTS = ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme")
# Every colour a kit table may fill a cell with: the header blue, the zebra
# and light-label surface, the signature grid's navy and the risk levels.
_KIT_FILLS = {BRAND_TABLE_HEADER_HEX, BRAND_SURFACE_HEX, BRAND_NAVY_HEX} | {
    str(colour) for colour in RISK_COLORS.values()
} | {str(DEFERRED_ASSESSMENT_FILL)}


def _font_parts(doc: Document) -> list[tuple[str, object]]:
    """The body, the styles and every header and footer part."""
    parts = [("document", doc.element), ("styles", doc.styles.element)]
    for rel in doc.part.rels.values():
        if not rel.is_external and rel.reltype.endswith(("/header", "/footer")):
            parts.append((str(rel.target_part.partname), rel.target_part.element))
    return parts


def _non_kit_fonts(doc: Document) -> list[tuple[str, list[str], list[str]]]:
    offenders = []
    for part, element in _font_parts(doc):
        for fonts in element.iter(qn("w:rFonts")):
            declared = {fonts.get(qn(slot)) for slot in _FONT_SLOTS} - {None}
            themed = [slot for slot in _THEME_FONT_SLOTS if fonts.get(qn(slot))]
            if declared - {FONT_FAMILY} or themed:
                offenders.append((part, sorted(declared), themed))
    return offenders


@pytest.mark.parametrize("tipo", CODE_BUILT_ATTACHMENTS)
def test_attachments_use_kit(generated_outputs, tipo):
    ok, path, message = generated_outputs[tipo]
    assert ok, message
    doc = Document(path)

    # Cover and back cover are the kit's art pages.
    firsts = design.section_first_blocks(doc)
    assert design.art_marker(firsts[0]) == f"vera-art:cover:{ATTACHMENT_COVERS[tipo]}"
    assert design.art_marker(firsts[-1]) == "vera-art:back_cover:back_vera"
    assert len(doc.sections) >= 2
    # The titled cover stands alone: the title block opens the next page.
    assert design.is_page_break_only(firsts[0].getnext())

    # No run, paragraph mark or style names a font other than Arial, and no
    # theme font slips back in through a theme attribute.
    assert _non_kit_fonts(doc) == []

    # Table header rows are the kit's blue; every other cell colour is a kit
    # colour too (no navy header bands, greys or pastel tints of their own).
    body = doc.element.body
    header_rows = body.xpath(".//w:tr[w:trPr/w:tblHeader]")
    assert header_rows, "no kit table header in the document"
    for row in header_rows:
        fills = [cell.xpath("./w:tcPr/w:shd/@w:fill") for cell in row.xpath("./w:tc")]
        assert fills and all(fill == [BRAND_TABLE_HEADER_HEX] for fill in fills), fills
    fills = set(body.xpath(".//w:tc/w:tcPr/w:shd/@w:fill"))
    assert fills <= _KIT_FILLS, sorted(fills - _KIT_FILLS)

    # Table text is the kit's 10 pt, set on every run that prints.
    table_size = str(int(TYPE_SCALE["table"] * 2))
    for run in body.xpath(".//w:tbl//w:r[w:t]"):
        text = "".join(run.xpath("./w:t/text()"))
        if text.strip():
            assert run.xpath("./w:rPr/w:sz/@w:val") == [table_size], text


# N2O's chemical-risk annex (2026-12-15): the model's chapters, one scheda per
# exposure row, the computed Rcum and the volatility chart.
def test_rischio_chimico_annex_follows_the_model(generated_outputs):
    ok, path, message = generated_outputs["ALLEGATO_RISCHIO_CHIMICO"]
    assert ok, message
    doc = Document(path)
    text = "\n".join(p.text for p in doc.paragraphs)
    for heading in (
        "Premessa",
        "Modello per la valutazione del rischio per la salute",
        "Modello per la valutazione del rischio per la sicurezza",
        "Anagrafica Aziendale",
        "Dati occupazionali",
        "Organizzazione Aziendale della Sicurezza",
        "Elenco delle sostanze e prodotti utilizzati",
        "Classificazione del livello di rischio",
        "Misure e principi generali per la prevenzione dei rischi",
        "Incompatibilità di alcune sostanze",
        "Attività di manutenzione",
        "Dichiarazione del Datore di Lavoro",
        "Allegati",
    ):
        assert heading in text, heading
    # One scheda per exposure row of the fixture, with its computed Rcum.
    assert text.count("SCHEDA DI RISCHIO") == 2
    cells = {c.text for t in doc.tables for r in t.rows for c in r.cells}
    assert "24,75" in cells
    # The volatility chart from the model is embedded.
    assert doc.inline_shapes
