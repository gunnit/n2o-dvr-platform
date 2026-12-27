"""Allegato Stress Lavoro-Correlato — metodologia INAIL."""

import os

from docx import Document

from app.services.document_generator.base import BaseDocumentGenerator
from app.services.document_generator.data_loader import load_stress_all
from app.services.document_generator.design import (
    add_back_cover,
    finish_document,
    setup_document,
)
from app.services.document_generator.docx_utils import (
    TEMPLATES_DIR,
    add_data_table,
    add_heading,
    add_kv_table,
    add_paragraph,
    find_table_index,
    page_break,
    remove_body_after,
    scrub_n2o_legacy_donor,
    slugify,
    strip_body_images,
)
from app.services.document_generator.donor_cover import (
    insert_kit_cover_at_top,
    normalize_fonts,
    strip_donor_cover,
)
from app.services.stress_calculator import (
    FINAL_THRESHOLDS,
    INDICATORS,
    TOTALE_B_THRESHOLDS,
    TOTALE_C_THRESHOLDS,
    _area_a_converted,
    _azione_per_livello,
    _band,
    _score_indicator,
    get_default_measures,
)

# One table per INAIL class, in checklist order, as N2O asked on 20 Oct 2026:
# "tante tabelle quante sono le classi di valutazione (A - B.1 - B.2 ...)",
# with each indicator's full wording rather than its number.
AREA_TITLES: dict[str, str] = {
    "A": "A - Indicatori aziendali",
    "B1": "B.1 - Funzione e cultura organizzativa",
    "B2": "B.2 - Ruolo nell'ambito dell'organizzazione",
    "B3": "B.3 - Evoluzione della carriera",
    "B4": "B.4 - Autonomia decisionale e controllo del lavoro",
    "B5": "B.5 - Rapporti interpersonali sul lavoro",
    "B6": "B.6 - Interfaccia casa-lavoro e conciliazione vita-lavoro",
    "C1": "C.1 - Ambiente di lavoro e attrezzature",
    "C2": "C.2 - Pianificazione dei compiti",
    "C3": "C.3 - Carico di lavoro e ritmo",
    "C4": "C.4 - Orario di lavoro",
}

TEMPLATE = TEMPLATES_DIR / "ALLEGATO STRESS DA LAVORO CORRELATO.docx"
TIPO_DOC = "allegato_stress"
DOC_TITLE = "Valutazione del Rischio Stress Lavoro-Correlato"

# The kit cover carries what the donor's own cover said (wording from
# draft PR #82).
COVER = {
    "title": "Valutazione del rischio stress lavoro-correlato",
    "subtitle": "Metodo degli indicatori oggettivi (INAIL)",
    "legal_basis": "ai sensi dell'art. 28, comma 1-bis, del D.Lgs. 81/2008 e s.m.i.",
}


class AllegatoStressGenerator(BaseDocumentGenerator):
    @staticmethod
    def _cut_donor_tail(doc: Document) -> None:
        """Drop the donor's own assessment from the template body.

        The last generic element is the blank "ORARIO DI LAVORO" checklist
        form that closes the INAIL method chapter; everything after it is
        N2O's filled assessment (scores, premises, staff roster with codici
        fiscali, officers, measures, scanned signatures). Every body picture
        goes as well — the consultancy mark returns on the kit cover and in
        the running footer.
        """
        last_generic = find_table_index(doc, "ORARIO DI LAVORO", occurrence=1)
        if last_generic is not None:
            remove_body_after(doc, last_generic)
        strip_body_images(doc)

    async def generate(self) -> str:
        data = await self.load_data()
        azienda = data["azienda"]
        generated_at = data["generated_at"]
        # One valutazione per mansione (plus the generale one): N2O asks for
        # an assessment of every mansione (segnalazione 2026-10-02), and the
        # allegato used to print a single arbitrary row of them.
        valutazioni = await load_stress_all(self.db, self.azienda_id)

        if TEMPLATE.exists():
            doc = Document(str(TEMPLATE))
            # The donor's cover (N2O's identity, revision history and a
            # stamped signature box in a page frame) ends at a section break;
            # the kit cover takes its place once the body is complete (spec
            # 2026-11-10 §4.4).
            strip_donor_cover(doc)
            # The template was authored from a real N2O self-assessment. Its
            # front matter and the INAIL method chapter (through the last blank
            # "ORARIO DI LAVORO" form) are generic; everything after — N2O's
            # filled checklists and scores, its company description with a
            # Street View photo and a satellite map, a 14-person staff roster
            # with codici fiscali, its safety officers by name, its measures and
            # four scanned signatures — is the donor's and is cut here by
            # structure (audit 2026-09-03). The generator appends the client's
            # own assessment below, so nothing the client needs is lost.
            self._cut_donor_tail(doc)
            scrub_n2o_legacy_donor(
                doc,
                azienda,
                drop_paragraph_markers=[
                    "offre un servizio di consulenza",
                    "La sede operativa di",
                    "svolge la sua attività",
                    "L'immobile è inserito",
                ],
            )
        else:
            doc = Document()
            setup_document(doc, profile="attachment")

        page_break(doc)
        add_heading(doc, f"VALUTAZIONE SPECIFICA - {azienda.ragione_sociale}", level=1)
        add_kv_table(doc, [
            ("Azienda", azienda.ragione_sociale or ""),
            ("Mansioni valutate", _mansioni_label(valutazioni)),
            ("Data valutazione", generated_at.strftime("%d/%m/%Y")),
            ("Metodologia", "INAIL 2011 - 3 aree: A Indicatori Aziendali, B Contesto del lavoro, C Contenuto del lavoro"),
        ])

        add_heading(doc, "Inquadramento normativo", level=2)
        add_paragraph(doc, "Art. 28 comma 1-bis del D.Lgs. 81/2008 prevede la valutazione del rischio stress lavoro-correlato secondo le indicazioni della Commissione Consultiva Permanente (metodologia INAIL 2011).")

        if valutazioni:
            if len(valutazioni) > 1:
                add_heading(doc, "Quadro riepilogativo per mansione", level=2)
                add_data_table(doc, ["Mansione", "Punteggio totale", "Livello di rischio"], [
                    [_mansione_titolo(v), _totale_label(v), v.livello_rischio or "—"]
                    for v in valutazioni
                ], centred_columns=(2,))
            for v in valutazioni:
                add_heading(doc, _mansione_titolo(v), level=2)
                _render_valutazione(doc, v)
        else:
            add_paragraph(doc, "Nessuna valutazione stress lavoro-correlato disponibile per questa azienda.", italic=True)

        add_heading(doc, "Sottoscrizione", level=2)
        add_data_table(doc, ["Ruolo", "Nominativo", "Firma"], [
            ["Datore di Lavoro", azienda.ragione_sociale or "", "________________________"],
            ["RSPP", "________________________", "________________________"],
            ["Medico Competente", "________________________", "________________________"],
            ["RLS", "________________________", "________________________"],
            ["Data", generated_at.strftime("%d/%m/%Y"), ""],
        ])

        version = await self._next_version()
        output_dir = self._get_output_dir()
        slug = slugify(azienda.ragione_sociale or "azienda")
        filepath = os.path.join(output_dir, f"{TIPO_DOC}_{slug}_v{version}.docx")
        # The kit's look on the donor (spec 2026-11-10 §4.4): its cover,
        # Arial at the donor's own sizes, the back cover.
        insert_kit_cover_at_top(
            doc,
            art_key="cover_stress",
            azienda=azienda,
            branding=self.branding,
            version=version,
            generated_at=generated_at,
            # The donor's Storico went with its cover: the kit's replaces it.
            revision_table=True,
            **COVER,
        )
        normalize_fonts(doc)
        add_back_cover(doc)
        # Audit 2026-09-03: the donor template's header/footer carried the
        # legacy N2O letterhead and literal placeholders; rewrite them from
        # the organization's branding and set honest file properties.
        finish_document(
            doc,
            title=DOC_TITLE,
            azienda=azienda,
            branding=self.branding,
            version=version,
            generated_at=generated_at,
            fill_cover=True,
        )
        doc.save(filepath)
        return filepath

    async def _next_version(self) -> int:
        return await self.resolve_version([TIPO_DOC, "ALLEGATO_STRESS"])


def _indicator_tables(doc, answers: dict) -> None:
    """One table per INAIL class (A, B.1 ... C.4): full indicator text, the
    answer given and the score it earns. Answers whose key is not in the
    catalogue are listed last so nothing recorded is dropped."""
    if not answers:
        add_paragraph(doc, "Nessun dato registrato.", italic=True, size=9)
        return
    known = set()
    for area, title in AREA_TITLES.items():
        rows = []
        for ind in INDICATORS:
            if ind["area"] != area:
                continue
            known.add(ind["id"])
            answer = answers.get(ind["id"])
            if answer is None:
                rows.append([ind["text"], "—", "—"])
                continue
            try:
                score = str(_score_indicator(ind, str(answer)))
            except (KeyError, ValueError):
                score = "—"
            rows.append([ind["text"], str(answer), score])
        if all(r[1] == "—" for r in rows):
            continue
        add_heading(doc, title, level=4)
        add_data_table(
            doc,
            ["Indicatore", "Risposta", "Punteggio"],
            rows,
            column_widths_cm=[11.0, 2.8, 2.7],
            centred_columns=(1, 2),
        )
    extra = [[str(k), str(v)] for k, v in answers.items() if k not in known]
    if extra:
        add_heading(doc, "Altre risposte registrate", level=4)
        add_data_table(doc, ["Voce", "Risposta"], extra)


def _render_valutazione(doc, stress) -> None:
    """Scores, outcome, measures and answers of one stress valutazione."""
    # INAIL bands per REFERENCE_DATA §3.4:
    #   Area A: raw 0-40 → converted 0/2/5 with band BASSO/MEDIO/ALTO
    #   Area B (Contesto, max 26): BASSO 0-8 / MEDIO 9-17 / ALTO 18-26
    #   Area C (Contenuto, max 36): BASSO 0-13 / MEDIO 14-25 / ALTO 26-36
    #   Total: BASSO 0-17 / MEDIO 18-34 / ALTO 35-67
    a_raw = stress.punteggio_a or 0
    b_raw = stress.punteggio_b or 0
    c_raw = stress.punteggio_c or 0
    a_conv, a_livello = _area_a_converted(a_raw)
    b_livello = _band(max(b_raw, 0), TOTALE_B_THRESHOLDS)
    c_livello = _band(max(c_raw, 0), TOTALE_C_THRESHOLDS)
    totale = stress.punteggio_totale if stress.punteggio_totale is not None else (a_conv + b_raw + c_raw)
    livello_final = stress.livello_rischio or _band(max(totale, 0), FINAL_THRESHOLDS)

    add_heading(doc, "Punteggi per area", level=3)
    add_data_table(doc, ["Area", "Punteggio grezzo", "Convertito", "Livello parziale"], [
        ["A - Indicatori aziendali (infortuni, assenze, turnover)", f"{a_raw} / 40", str(a_conv), a_livello],
        ["B - Contesto del lavoro (organizzazione, ruoli, rapporti)", f"{b_raw} / 26", str(max(b_raw, 0)), b_livello],
        ["C - Contenuto del lavoro (ambiente, compiti, ritmo, orario)", f"{c_raw} / 36", str(c_raw), c_livello],
    ], centred_columns=(3,))
    add_paragraph(
        doc,
        "Nota: il punteggio dell'Area A è convertito sulla scala 0/2/5 prima di essere sommato a B e C (max teorico totale = 67). Soglie: 0-17 BASSO, 18-34 MEDIO, 35-67 ALTO.",
        italic=True,
        size=9,
    )

    add_heading(doc, "Esito complessivo", level=3)
    add_kv_table(doc, [
        ("Punteggio totale (A conv + B + C)", f"{totale} / 67"),
        ("Livello di rischio", livello_final),
        ("Azione conseguente", _azione_per_livello(livello_final)),
    ])

    add_heading(doc, "Misure correttive", level=3)
    if stress.misure_correttive:
        add_paragraph(doc, stress.misure_correttive)
    else:
        for m in get_default_measures(livello_final):
            add_paragraph(doc, f"• {m}")

    add_heading(doc, "Dettaglio indicatori per area", level=3)
    # The three JSON columns are just a split of one answer map (their names
    # are swapped vs the INAIL labels); merge them and group by class.
    _indicator_tables(doc, {
        **(stress.area_a_eventi_sentinella or {}),
        **(stress.area_b_contenuto_lavoro or {}),
        **(stress.area_c_contesto_lavoro or {}),
    })


def _mansione_titolo(stress) -> str:
    return f"Mansione: {stress.mansione}" if stress.mansione else "Valutazione generale (azienda intera)"


def _mansioni_label(valutazioni) -> str:
    names = [v.mansione for v in valutazioni if v.mansione]
    if not valutazioni:
        return "N/D"
    if not names:
        return "Valutazione generale"
    return ", ".join(names)


def _totale_label(stress) -> str:
    return f"{stress.punteggio_totale} / 67" if stress.punteggio_totale is not None else "—"
