"""HACCP Manuale di Autocontrollo - Reg. CE 852/2004 + Reg. CE 178/2002.

The HACCP.docx template carries the comprehensive regulatory corpus
(definizioni, riferimenti legislativi, attrezzature, SSOP, SOP 01..N,
botulino procedures, allergeni) — ~1350 paragraphs, ~290 headings,
20 tables. This generator's job is azienda-specific *customization*
appended after the template body: cover header, attività/CCPs/forms
table, supplier protocol references, monitoring schedule, sign-off.
"""

import os

from docx import Document
from sqlalchemy import func, select

from app.data.haccp_activity_types import ccp_process_key, is_prerequisite, process_flow
from app.models.documento_generato import DocumentoGenerato
from app.services.document_generator.base import BaseDocumentGenerator
from app.services.document_generator.data_loader import load_haccp
from app.services.document_generator.design import (
    add_back_cover,
    finish_document,
    setup_document,
)
from app.services.document_generator.docx_utils import (
    _set_cell_text_keep_format,
    _set_paragraph_text_keep_format,
    scrub_body,
    TEMPLATES_DIR,
    add_data_table,
    add_heading,
    add_kv_table,
    add_paragraph,
    format_sede,
    page_break,
    replace_placeholders,
    slugify,
)
from app.services.document_generator.donor_cover import (
    insert_kit_cover_at_top,
    normalize_fonts,
    strip_donor_cover,
)

TEMPLATE = TEMPLATES_DIR / "HACCP.docx"
TIPO_DOC = "haccp"
DOC_TITLE = "Manuale di Autocontrollo HACCP"

# The kit cover carries what the donor's own cover said (wording from
# draft PR #82).
COVER = {
    "title": "Manuale di autocontrollo per l'igiene degli alimenti",
    "eyebrow": "Sistema di autocontrollo HACCP",
    "legal_basis": "ai sensi del Reg. (CE) 852/2004 e del D.Lgs. 193/2007",
}

# The procedures the template body actually documents, with its own codes,
# so the index and the body cross-reference each other. The previous index
# listed 25 invented codes (SOP 02 = sanificazione, SOP 10 = abbattimento…)
# that contradicted the body (SOP 02 = infestanti, SOP-10 = ricevimento).
SOP_INDEX: list[tuple[str, str]] = [
    ("SSOP", "Procedure operative standard di sanificazione"),
    ("SOP 01", "Manutenzione dei locali e delle attrezzature"),
    ("SOP 02", "Controllo degli infestanti"),
    ("SOP 03", "Igiene e salute del personale"),
    ("SOP 04", "Formazione"),
    ("SOP 06", "Qualità dell'acqua"),
    ("SOP 07", "Gestione dei rifiuti"),
    ("SOP 08", "Selezione dei fornitori"),
    ("SOP 09", "Rintracciabilità"),
    ("SOP 10", "Ricevimento delle materie prime"),
    ("SOP 12", "Gestione della catena del freddo"),
    ("SOP 21", "Materiali e oggetti a contatto con gli alimenti (MOCA)"),
]

_DONOR_PRODUCT_TITLE = "Prodotti di panetteria per la vendita"
_DONOR_PRODUCT_MARKERS = (
    "Trattasi di prodotti finiti pronti alla vendita",
    "Successivamente vengono mondati, lavati e puliti",
)


def _customize_donor_body(doc: Document, azienda, config, ambienti) -> None:
    """Replace the donor restaurant's specifics left in the template body
    (segnalazione 2026-10-02): its HACCP manager's name, its bakery product
    description and its list of premises."""
    resp = ((config.responsabile_haccp if config else None) or "").strip()
    scrub_body(doc, {
        "Sig. BARONI ANDREA GUALTIERO": resp or "Responsabile HACCP",
        "BARONI ANDREA GUALTIERO": resp or "________________",
    })

    tipi = [t for t in ((config.tipi_alimenti_trattati if config else None) or []) if t]
    tipologia = ((config.tipologia_attivita if config else None) or "").replace("_", " ")
    for paragraph in list(doc.paragraphs):
        text = paragraph.text.strip()
        if text == _DONOR_PRODUCT_TITLE:
            label = ", ".join(tipi) if tipi else "da definire al primo audit"
            _set_paragraph_text_keep_format(paragraph, f"Alimenti trattati: {label}")
        elif any(text.startswith(m) for m in _DONOR_PRODUCT_MARKERS):
            if text.startswith(_DONOR_PRODUCT_MARKERS[0]):
                _set_paragraph_text_keep_format(
                    paragraph,
                    "Le materie prime vengono controllate al ricevimento, conservate secondo "
                    "la loro natura e lavorate nelle fasi indicate nel diagramma di flusso "
                    f"dell'attività{f' ({tipologia})' if tipologia else ''}, riportato nella "
                    "personalizzazione aziendale in calce al presente manuale.",
                )
            else:
                paragraph._p.getparent().remove(paragraph._p)

    nomi = [(getattr(a, "nome", None) or "").strip() for a in ambienti]
    nomi = [n for n in nomi if n]
    if nomi:
        for table in doc.tables:
            if table.rows and table.rows[0].cells[0].text.strip().upper() == "LOCALI":
                body = list(table.rows)[1:]
                for index, nome in enumerate(nomi):
                    row = body[index] if index < len(body) else table.add_row()
                    _set_cell_text_keep_format(row.cells[0], nome.upper())
                for row in body[len(nomi):]:
                    row._tr.getparent().remove(row._tr)
                break

class HaccpManualeGenerator(BaseDocumentGenerator):
    async def generate(self) -> str:
        data = await self.load_data()
        azienda = data["azienda"]
        generated_at = data["generated_at"]
        config, forms = await load_haccp(self.db, self.azienda_id)

        if TEMPLATE.exists():
            doc = Document(str(TEMPLATE))
            # The donor's cover (white type on a black full-page shape) runs
            # up to the Definizioni chapter, in the same section; the kit
            # cover takes its place once the body is complete (spec
            # 2026-11-10 §4.4).
            strip_donor_cover(doc, stop_text="Definizioni")
            replace_placeholders(doc, {"RAGIONE SOCIALE": azienda.ragione_sociale or "", "[AZIENDA]": azienda.ragione_sociale or ""})
            # Audit 2026-09-03: the template is a third-party restaurant's
            # manual. Swap its identity for the client's wherever it is
            # named.
            _via = (getattr(azienda, 'sede_legale_via', None) or '').strip()
            _citta = (getattr(azienda, 'sede_legale_citta', None) or '').strip()
            scrub_body(doc, {
                'SAMSARA & VOLTA ROSSA': azienda.ragione_sociale or '',
                'SAMSARA': azienda.ragione_sociale or '',
                'VOLTA ROSSA': '',
                'via Increa, 70': _via,
                'Brugherio': _citta,
            })
            _customize_donor_body(doc, azienda, config, data.get("ambienti") or [])
        else:
            doc = Document()
            setup_document(doc, profile="attachment")

        page_break(doc)
        add_heading(doc, f"MANUALE HACCP - {azienda.ragione_sociale}", level=1)
        add_kv_table(doc, [
            ("Azienda", azienda.ragione_sociale or ""),
            ("Sede operativa", format_sede(azienda, "legale")),
            ("P.IVA", azienda.partita_iva or "—"),
            ("Tipologia attività", (config.tipologia_attivita if config else "—") or "—"),
            ("Numero pasti/giorno", str(config.numero_pasti_giorno) if (config and config.numero_pasti_giorno) else "—"),
            ("Responsabile HACCP", (config.responsabile_haccp if config else "—") or "—"),
            ("Data emissione", generated_at.strftime("%d/%m/%Y")),
            ("Riferimenti normativi", "Reg. CE 852/2004, Reg. CE 178/2002, Reg. CE 2073/2005, Reg. UE 1169/2011"),
        ])

        add_heading(doc, "Campo di applicazione", level=2)
        add_paragraph(doc, "Il presente manuale si applica a tutte le fasi di preparazione, cottura, conservazione e somministrazione degli alimenti svolte presso l'azienda. Le procedure operative standard (SOP) descritte nel corpo del documento sono adottate integralmente con eventuali personalizzazioni indicate di seguito.")

        add_heading(doc, "Principi HACCP applicati", level=2)
        add_paragraph(doc, "Il sistema si fonda sui 7 principi Codex Alimentarius: 1) analisi dei pericoli, 2) identificazione CCP, 3) limiti critici, 4) monitoraggio, 5) azioni correttive, 6) verifica, 7) documentazione. Per ciascun principio le evidenze sono registrate sulle schede di autocontrollo SA-01 ÷ SA-16.")

        if config:
            add_heading(doc, "Alimenti trattati", level=2)
            tipi = config.tipi_alimenti_trattati or []
            if tipi:
                add_paragraph(doc, ", ".join(tipi))
            else:
                add_paragraph(doc, "Da definire — completare al primo audit del Responsabile HACCP.", italic=True)

            ccps = sorted(
                [c for c in (config.ccps or []) if isinstance(c, dict)],
                key=ccp_process_key,
            )

            # Segnalazione 2026-10-02 "da rivedere passaggi HACCP": the
            # process steps, in order, then the CCPs along the same flow with
            # every field the operator entered (fase, pericolo, frequenza
            # and azione correttiva used to be dropped).
            add_heading(doc, "Diagramma di flusso delle fasi", level=2)
            flow = process_flow(ccps, config.tipologia_attivita)
            add_data_table(doc, ["N.", "Fase del processo"], [
                [str(i), fase] for i, fase in enumerate(flow, 1)
            ], column_widths_cm=[1.5, 15.0])
            add_paragraph(doc, " → ".join(flow), italic=True, size=9)

            add_heading(doc, "Punti critici di controllo (CCP) - personalizzazione azienda", level=2)
            process_ccps = [c for c in ccps if not is_prerequisite(c)]
            prerequisiti = [c for c in ccps if is_prerequisite(c)]
            if process_ccps:
                add_data_table(
                    doc,
                    ["CCP", "Fase", "Pericolo", "Limite critico", "Monitoraggio e frequenza", "Azione correttiva"],
                    [[
                        f"{c.get('codice', '')} {c.get('nome', '')}".strip(),
                        c.get("fase", "") or "",
                        c.get("pericolo", "") or "",
                        c.get("limite_critico", "") or "",
                        "; ".join(x for x in (
                            c.get("monitoraggio") or "Verifica e registrazione su scheda",
                            c.get("frequenza") or "",
                        ) if x),
                        c.get("azione_correttiva", "") or "",
                    ] for c in process_ccps],
                )
            if prerequisiti:
                add_heading(doc, "Prerequisiti igienici (buone prassi)", level=3)
                add_paragraph(
                    doc,
                    "Igiene del personale e sanificazione sono prerequisiti del sistema "
                    "(SOP 03 e SSOP del presente manuale): sono controllati con continuità "
                    "come i CCP, ma non sono fasi del processo.",
                    italic=True,
                    size=9,
                )
                add_data_table(
                    doc,
                    ["Prerequisito", "Pericolo", "Requisito", "Controllo e frequenza", "Azione correttiva"],
                    [[
                        c.get("nome", "") or "",
                        c.get("pericolo", "") or "",
                        c.get("limite_critico", "") or "",
                        "; ".join(x for x in (c.get("monitoraggio") or "", c.get("frequenza") or "") if x),
                        c.get("azione_correttiva", "") or "",
                    ] for c in prerequisiti],
                )
            if not ccps:
                add_paragraph(doc, "CCP da definire — il piano di base prevede CCP su Ricevimento, Stoccaggio, Cottura, Raffreddamento, Conservazione. Confermare al primo audit.", italic=True)

            # Feedback #65 — equipment list, highlighting which items are
            # subject to HACCP control (cleaning/maintenance/temperature plan).
            add_heading(doc, "Attrezzature e controllo HACCP", level=2)
            attrezzature = config.attrezzature or []
            if attrezzature:
                rows = [[
                    a.get("nome", ""),
                    "Sì" if a.get("sotto_controllo_haccp") else "No",
                ] for a in attrezzature]
                add_data_table(doc, ["Attrezzatura", "Sottoposta a controllo HACCP"], rows)
            else:
                add_paragraph(doc, "Elenco attrezzature da definire — censire le attrezzature e indicare quelle sottoposte a controllo HACCP al primo audit.", italic=True)

        add_heading(doc, "Indice delle Procedure Operative Standard (SOP)", level=2)
        add_paragraph(doc, "Le seguenti SOP sono documentate per esteso nel corpo del manuale (D.Lgs. 193/2007, Reg. CE 852/2004 Allegato II). Il responsabile HACCP verifica che ciascuna SOP applicabile sia stata trasmessa al personale.", italic=True, size=9)
        add_data_table(doc, ["Codice", "Titolo"], [[code, title] for code, title in SOP_INDEX])

        add_heading(doc, "Procedure di monitoraggio", level=2)
        add_paragraph(doc, "Ogni CCP e monitorato mediante le schede di autocontrollo SA-01 ÷ SA-16 (allegate), compilate secondo la frequenza indicata in ciascuna scheda. Le registrazioni sono archiviate per almeno 12 mesi e disponibili alle Autorità di controllo (ASL, NAS, USMAF).")

        add_heading(doc, "Gestione delle non conformità", level=2)
        add_paragraph(doc, "In caso di superamento dei limiti critici, l'alimento viene isolato e identificato. Se non recuperabile, viene smaltito con registrazione sulla scheda SA-13 (gestione non conformità). L'azione correttiva viene comunicata al responsabile HACCP e, se l'alimento e già stato distribuito, si attiva la procedura di richiamo/ritiro (Reg. CE 178/2002 art. 19).")

        add_heading(doc, "Formazione del personale", level=2)
        add_paragraph(doc, "Tutti gli operatori del settore alimentare (O.S.A.) ricevono formazione HACCP ai sensi dell'art. 4 Reg. CE 852/2004 all'assunzione, con aggiornamento biennale. Per gli addetti alla manipolazione di alimenti deperibili è prevista formazione specifica annuale (Accordo Stato-Regioni 27/01/2010).")

        add_heading(doc, "Verifica e revisione del piano", level=2)
        add_paragraph(doc, "Il piano HACCP e oggetto di verifica almeno annuale da parte del Responsabile HACCP, e di revisione straordinaria in caso di: variazione attività/menu, nuova attrezzatura, non conformità ripetute, modifiche normative, segnalazioni delle Autorità di controllo.")

        add_heading(doc, "Schede di autocontrollo allegate", level=2)
        if forms:
            add_data_table(doc, ["Codice", "Titolo"], [[f.form_code, f.form_title] for f in forms])
        else:
            add_paragraph(doc, "Schede in fase di configurazione — generare tramite il modulo HACCP_FORMS.", italic=True)

        add_heading(doc, "Sottoscrizione", level=2)
        add_data_table(doc, ["Ruolo", "Nominativo", "Firma"], [
            ["Datore di lavoro / O.S.A.", azienda.ragione_sociale or "", "________________________"],
            ["Responsabile HACCP", (config.responsabile_haccp if config else "") or "________________________", "________________________"],
            ["Data emissione", generated_at.strftime("%d/%m/%Y"), ""],
        ])

        version = await self._next_version()
        output_dir = self._get_output_dir()
        slug = slugify(azienda.ragione_sociale or "azienda")
        filepath = os.path.join(output_dir, f"{TIPO_DOC}_{slug}_v{version}.docx")
        # The kit's look on the donor (spec 2026-11-10 §4.4): its cover,
        # Arial at the donor's own sizes, the back cover.
        insert_kit_cover_at_top(
            doc,
            art_key="cover_haccp",
            azienda=azienda,
            branding=self.branding,
            version=version,
            generated_at=generated_at,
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
        return await self.resolve_version([TIPO_DOC, "HACCP"])
