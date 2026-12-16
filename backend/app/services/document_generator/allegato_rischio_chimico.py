"""Allegato Valutazione del Rischio Chimico — Titolo IX Capo I D.Lgs. 81/2008
(modello MoVaRisCh).

N2O asked for it "ex novo come allegato" on 2026-12-15 and sent its model,
``templates/luca_2026-12-15/Rischio_ChimTel_00546_10.2026.docx``. This
generator follows that model's order and wording, in the design kit's look
(Arial, kit tables, per-attachment cover ``cover_chimico``):

  1. Cover, storico delle revisioni, indice
  2. Premessa, Modello per la salute, Modello per la sicurezza (static text
     and score tables, extracted verbatim from the model into
     ``app/data/rischio_chimico_testi.json`` by
     ``scripts/extract_rischio_chimico_testi.py``)
  3. Anagrafica, Dati occupazionali, Descrizione dell'attività,
     Organizzazione della sicurezza (from the survey)
  4. Elenco delle sostanze, Classificazione del livello di rischio per
     lavoratore (from the schede)
  5. Misure generali, Immagazzinamento, Incompatibilità, Manutenzione
     (static)
  6. Dichiarazione del Datore di Lavoro, firme
  7. Allegati: one 20-row scheda di rischio per exposure row

The model is not loaded as a donor: it is a completed assessment of a real
client, and nothing of that client may reach another client's document.

Who is exposed (the model prints one scheda per product and declares each
exposed worker "esposto a tutte le sostanze"): a scheda bound to a worker
covers that worker; one bound to an ambiente covers the workers assigned to
it; an unbound one covers every employee except the employer and the
external consultants (the model lists the employer only when he is also a
worker, which the operator expresses by binding a scheda to him).
"""

from __future__ import annotations

import json
import os
from datetime import datetime
from functools import lru_cache
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm
from docx.table import _Cell

from app.services.document_generator.allegato_vdt import (
    ORGANIGRAMMA_HEADERS,
    organigramma_rows,
)
from app.services.document_generator.base import BaseDocumentGenerator
from app.services.document_generator.data_loader import load_rischio_chimico
from app.services.document_generator.design import (
    add_back_cover,
    add_cover,
    add_revision_table,
    add_toc,
    finalize_toc,
    finish_document,
    setup_document,
)
from app.services.document_generator.docx_utils import (
    BACKEND_ROOT,
    BRAND_SURFACE_HEX,
    BRAND_TABLE_HEADER_HEX,
    HEADER_TEXT,
    NOTE_GREY,
    RISK_COLORS,
    TYPE_SCALE,
    add_body_paragraph,
    add_bullets,
    add_data_table,
    add_heading,
    add_kv_table,
    add_signature_grid,
    format_comune,
    page_break,
    set_run_font,
    set_table_borders,
    shade_cell,
    slugify,
    style_header_row,
    write_cell,
)
from app.services.document_generator.dvr_master import _employee_persons
from app.services.rischio_chimico_service import missing_inputs

TIPO_DOC = "allegato_rischio_chimico"
DOC_TITLE = "Valutazione del Rischio Chimico"

TESTI_PATH = BACKEND_ROOT / "app" / "data" / "rischio_chimico_testi.json"
IMAGES = {
    "volatilita_liquidi": BACKEND_ROOT / "assets" / "rischio_chimico" / "volatilita_liquidi.png",
}

TUTTE_LE_SOSTANZE = (
    "Il lavoratore è esposto a tutte le sostanze e prodotti chimici sopra elencati"
)

# Wording of the distance classes as N2O's model prints them.
DISTANZA_TESTO = {
    "< 1 m": "Inferiore a 1 metro",
    "1 - 3 m": "Da 1 a 3 metri",
    "3 - 5 m": "Da 3 a 5 metri",
    "5 - 10 m": "Da 5 a 10 metri",
    ">= 10 m": "Maggiore o uguale a 10 metri",
}

# Level colours, from the kit's risk palette: irrelevant / low on green,
# above the threshold on red, a "Non Basso" safety level on orange.
LEVEL_FILL = {
    "IRRILEVANTE": RISK_COLORS["ACCETTABILE"],
    "SUPERIORE": RISK_COLORS["GRAVE"],
    "BASSO": RISK_COLORS["ACCETTABILE"],
    "NON BASSO": RISK_COLORS["MODESTO"],
}

DA_COMPLETARE = "Da completare"


@lru_cache(maxsize=1)
def testi() -> dict:
    return json.loads(Path(TESTI_PATH).read_text(encoding="utf-8"))["chapters"]


# ---------------------------------------------------------------------------
# Number formatting (Italian decimal comma, as in the model)
# ---------------------------------------------------------------------------

def fmt_num(value) -> str:
    if value is None:
        return "—"
    number = float(value)
    if number == int(number):
        return str(int(number))
    return f"{number:.2f}".rstrip("0").rstrip(".").replace(".", ",")


# ---------------------------------------------------------------------------
# Static blocks
# ---------------------------------------------------------------------------

def _note(doc, text: str):
    paragraph = doc.add_paragraph()
    set_run_font(paragraph.add_run(text), size=TYPE_SCALE["note"], italic=True, color=NOTE_GREY)
    return paragraph


def _centered_bold(doc, text: str):
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_run_font(paragraph.add_run(text), bold=True)
    return paragraph


def _header_rows(rows: list[list[dict]]) -> int:
    """How many leading rows are the table's header: the first, plus the
    second when the first one's vertical merges continue into it."""
    if len(rows) > 1 and any(c.get("vmerge") == "continue" for c in rows[1]):
        return 2
    return 1


def add_reference_table(doc, rows: list[list[dict]]):
    """A static score/matrix table from the model, with its merges, in the
    kit's look: header rows on the table blue, zebra body rows."""
    ncols = max(sum(c.get("span", 1) for c in row) for row in rows)
    table = doc.add_table(rows=len(rows), cols=ncols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    n_header = _header_rows(rows)
    restart_at: dict[int, object] = {}
    for r, row in enumerate(rows):
        col = 0
        for cell_spec in row:
            span = cell_spec.get("span", 1)
            cell = table.cell(r, col)
            if span > 1:
                cell = cell.merge(table.cell(r, col + span - 1))
            vmerge = cell_spec.get("vmerge")
            if vmerge == "continue" and col in restart_at:
                restart_at[col] = restart_at[col].merge(cell)
            else:
                text = cell_spec.get("t", "")
                centred = WD_ALIGN_PARAGRAPH.CENTER if (r < n_header or col > 0) and ncols > 1 else None
                write_cell(cell, text, align=centred)
                if vmerge == "restart":
                    restart_at[col] = cell
                elif col in restart_at:
                    del restart_at[col]
                if r >= n_header and (r - n_header) % 2 == 1:
                    shade_cell(cell, BRAND_SURFACE_HEX)
            col += span
    for r in range(n_header):
        style_header_row(table.rows[r])
        # A vertically merged cell's continuation is its own w:tc, which
        # row.cells hides behind the merge origin: give it the fill too.
        for tc in table.rows[r]._tr.tc_lst:
            shade_cell(_Cell(tc, table), BRAND_TABLE_HEADER_HEX)
    set_table_borders(table)
    return table


def render_blocks(doc, blocks: list[dict]) -> None:
    bullets: list[str] = []

    def flush():
        if bullets:
            add_bullets(doc, list(bullets))
            bullets.clear()

    for block in blocks:
        kind = block["kind"]
        if kind == "bullet":
            bullets.append(block["text"])
            continue
        flush()
        if kind == "p":
            add_body_paragraph(doc, block["text"])
        elif kind == "h2":
            add_heading(doc, block["text"], level=2)
        elif kind == "h3":
            add_heading(doc, block["text"], level=3)
        elif kind == "formula" or kind == "caption":
            _centered_bold(doc, block["text"])
        elif kind == "image":
            path = IMAGES.get(block["name"])
            if path and path.exists():
                paragraph = doc.add_paragraph()
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                paragraph.add_run().add_picture(str(path), width=Cm(9))
        elif kind == "table":
            add_reference_table(doc, block["rows"])
            doc.add_paragraph("")
    flush()


# ---------------------------------------------------------------------------
# Exposure maths over the stored rows (pure: unit-tested without a DB)
# ---------------------------------------------------------------------------

def is_scored(row) -> bool:
    return not missing_inputs(row) and getattr(row, "livello_salute", None) is not None


def exposed_workers(row, employees: list) -> list:
    """The workers a scheda covers (see the module docstring)."""
    persona_id = getattr(row, "persona_id", None)
    if persona_id is not None:
        return [p for p in employees if p.id == persona_id]
    ambiente_id = getattr(row, "ambiente_id", None)
    if ambiente_id is not None:
        return [
            p for p in employees
            if any(getattr(a, "id", None) == ambiente_id for a in (getattr(p, "ambienti", None) or []))
        ]
    return [p for p in employees if not getattr(p, "ruolo_datore_lavoro", False)]


def _worst(levels: list[str], order: list[str]) -> str | None:
    known = [lvl for lvl in levels if lvl in order]
    return max(known, key=order.index) if known else None


def classification_rows(rows: list, employees: list, sostanze_by_id: dict) -> list[list[str]]:
    """One row per exposed worker: nominativo, mansione, sostanze, livello
    salute, livello sicurezza (worst across that worker's schede)."""
    all_sostanze = {r.sostanza_id for r in rows if r.sostanza_id in sostanze_by_id}
    per_worker: dict = {}
    order: list = []
    for row in rows:
        if row.sostanza_id not in sostanze_by_id:
            continue
        for person in exposed_workers(row, employees):
            if person.id not in per_worker:
                per_worker[person.id] = (person, [])
                order.append(person.id)
            per_worker[person.id][1].append(row)

    out: list[list[str]] = []
    for pid in order:
        person, schede = per_worker[pid]
        sostanze = {r.sostanza_id for r in schede}
        if sostanze == all_sostanze and len(all_sostanze) > 1:
            sostanze_txt = TUTTE_LE_SOSTANZE
        else:
            names = []
            for r in schede:
                name = sostanze_by_id[r.sostanza_id].nome_prodotto
                if name not in names:
                    names.append(name)
            sostanze_txt = "\n".join(names)
        scored = [r for r in schede if is_scored(r)]
        salute = _worst([r.livello_salute for r in scored], ["Irrilevante", "Superiore"])
        sicurezza = _worst([r.livello_sicurezza for r in scored], ["Basso", "Non Basso"])
        incomplete = len(scored) < len(schede)
        out.append([
            (person.nominativo or "—").upper(),
            (person.mansione or "—").upper(),
            sostanze_txt,
            (salute.upper() if salute else DA_COMPLETARE) + (" *" if incomplete and salute else ""),
            (sicurezza.upper() if sicurezza else DA_COMPLETARE) + (" *" if incomplete and sicurezza else ""),
        ])
    return out


def _level_fill(cell, text: str) -> None:
    colour = LEVEL_FILL.get(text.replace("*", "").strip().upper())
    for paragraph in cell.paragraphs:
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if colour is None:
        return
    shade_cell(cell, str(colour))
    for paragraph in cell.paragraphs:
        for run in paragraph.runs:
            set_run_font(run, bold=True, color=HEADER_TEXT)


# ---------------------------------------------------------------------------
# Generator
# ---------------------------------------------------------------------------

class AllegatoRischioChimicoGenerator(BaseDocumentGenerator):
    async def generate(self) -> str:
        data = await self.load_data()
        azienda = data["azienda"]
        persone = data["persone"]
        generated_at: datetime = data["generated_at"]
        sostanze = list(data.get("sostanze_chimiche") or [])
        sostanze_by_id = {s.id: s for s in sostanze}
        rows = [r for r in await load_rischio_chimico(self.db, self.azienda_id)]
        employees = _employee_persons(persone)
        version = await self._next_version()

        doc = Document()
        setup_document(doc, profile="attachment")
        add_cover(
            doc,
            art_key="cover_chimico",
            title="Documento di valutazione del rischio da esposizione ad agenti chimici",
            legal_basis="ex Titolo IX Capo I D.Lgs. n. 81/2008 e s.m.i. (D.Lgs. 106/09)",
            azienda=azienda,
            branding=self.branding,
            version=version,
            generated_at=generated_at,
        )
        add_revision_table(doc, version, generated_at)
        toc_anchors = add_toc(doc)
        t = testi()

        add_heading(doc, "Premessa", level=1)
        render_blocks(doc, t["premessa"])
        page_break(doc)
        add_heading(doc, "Modello per la valutazione del rischio per la salute", level=1)
        render_blocks(doc, t["modello_salute"])
        page_break(doc)
        add_heading(doc, "Modello per la valutazione del rischio per la sicurezza", level=1)
        render_blocks(doc, t["modello_sicurezza"])
        page_break(doc)

        self._add_anagrafica(doc, azienda, persone)
        self._add_dati_occupazionali(doc, employees)
        self._add_descrizione(doc, azienda)
        self._add_organizzazione(doc, persone)
        self._add_elenco_sostanze(doc, rows, sostanze, sostanze_by_id)
        self._add_classificazione(doc, rows, employees, sostanze_by_id)
        self._add_misure_generali(doc, t["misure_generali"])

        add_heading(
            doc,
            "Indicazioni pratiche per l’immagazzinamento in sicurezza di prodotti chimici pericolosi",
            level=1,
        )
        render_blocks(doc, t["immagazzinamento"])
        add_heading(doc, "Incompatibilità di alcune sostanze", level=1)
        render_blocks(doc, t["incompatibilita"])
        add_heading(doc, "Attività di manutenzione", level=1)
        render_blocks(doc, t["manutenzione"])
        page_break(doc)

        self._add_dichiarazione(doc, azienda, persone, generated_at)
        self._add_schede(doc, rows, sostanze_by_id)

        finalize_toc(doc, *toc_anchors)
        add_back_cover(doc)
        finish_document(
            doc,
            title=DOC_TITLE,
            azienda=azienda,
            branding=self.branding,
            version=version,
            generated_at=generated_at,
        )

        output_dir = self._get_output_dir()
        slug = slugify(azienda.ragione_sociale or "azienda")
        filepath = os.path.join(output_dir, f"{TIPO_DOC}_{slug}_v{version}.docx")
        doc.save(filepath)
        return filepath

    async def _next_version(self) -> int:
        return await self.resolve_version([TIPO_DOC, "ALLEGATO_RISCHIO_CHIMICO"])

    # -- sections -----------------------------------------------------------

    @staticmethod
    def _names(persone, flag: str) -> str:
        names = [p.nominativo for p in persone if getattr(p, flag, False) and p.nominativo]
        return ", ".join(names).upper() if names else "/"

    def _add_anagrafica(self, doc, azienda, persone) -> None:
        add_heading(doc, "Anagrafica Aziendale", level=1)
        ateco = getattr(azienda, "codice_ateco", None)
        attivita = getattr(azienda, "attivita", None)
        add_kv_table(doc, [
            ("Azienda", azienda.ragione_sociale or "—"),
            ("Attività", " - ".join(x for x in (ateco, attivita) if x) or "—"),
            ("Sede legale", ", ".join(x for x in (
                azienda.sede_legale_via or "",
                format_comune(getattr(azienda, "cap_legale", None), azienda.sede_legale_citta,
                              getattr(azienda, "provincia_legale", None)),
            ) if x and x != "—") or "—"),
            ("Sede operativa", ", ".join(x for x in (
                getattr(azienda, "sede_operativa_via", None) or "",
                format_comune(getattr(azienda, "cap_operativa", None),
                              getattr(azienda, "sede_operativa_citta", None),
                              getattr(azienda, "provincia_operativa", None)),
            ) if x and x != "—") or "—"),
            ("Datore di Lavoro", self._names(persone, "ruolo_datore_lavoro")),
            ("Responsabile del Servizio di Prevenzione e Protezione", self._names(persone, "ruolo_rspp")),
            ("Addetto del Servizio di Prevenzione e Protezione", self._names(persone, "ruolo_aspp")),
            ("Medico Competente", self._names(persone, "ruolo_medico_competente")),
            ("Dirigente per la sicurezza", self._names(persone, "ruolo_dirigente")),
            ("Rappresentanti dei Lavoratori per la Sicurezza", self._names(persone, "ruolo_rls")),
        ])
        page_break(doc)

    def _add_dati_occupazionali(self, doc, employees) -> None:
        add_heading(doc, "Dati occupazionali", level=1)
        add_data_table(doc, ORGANIGRAMMA_HEADERS, organigramma_rows(employees))
        page_break(doc)

    def _add_descrizione(self, doc, azienda) -> None:
        from app.services.document_generator.dvr_master import DVRMasterGenerator

        add_heading(doc, "Descrizione dell’azienda e dell’attività", level=1)
        add_body_paragraph(
            doc,
            "Il presente documento è redatto ai sensi del Titolo IX Capo I del "
            "D.Lgs. 81/2008 e s.m.i. e ha lo scopo di individuare, analizzare e "
            "valutare i rischi per la salute e la sicurezza dei lavoratori derivanti "
            "dalla presenza di agenti chimici pericolosi nell’attività di "
            f"{azienda.ragione_sociale or 'questa azienda'}.",
        )
        paragraphs = DVRMasterGenerator._split_descrizione_paragraphs(
            (getattr(azienda, "descrizione_attivita", None) or "").strip()
        )
        if paragraphs:
            for body in paragraphs:
                add_body_paragraph(doc, body)
        else:
            _note(doc, "[Descrizione dell'attività da compilare durante la revisione]")
        add_body_paragraph(
            doc,
            "Il presente documento definisce le misure di prevenzione e protezione "
            "adottate, nonché le procedure organizzative e comportamentali volte a "
            "garantire la tutela dei lavoratori.",
        )
        page_break(doc)

    def _add_organizzazione(self, doc, persone) -> None:
        add_heading(doc, "Organizzazione Aziendale della Sicurezza", level=1)
        add_kv_table(doc, [
            ("Datore di Lavoro", self._names(persone, "ruolo_datore_lavoro")),
            ("Responsabile del Servizio di Prevenzione e Protezione", self._names(persone, "ruolo_rspp")),
            ("Rappresentante dei Lavoratori per la Sicurezza", self._names(persone, "ruolo_rls")),
            ("Medico Competente", self._names(persone, "ruolo_medico_competente")),
        ])
        doc.add_paragraph("")
        add_body_paragraph(
            doc,
            "Il Datore di Lavoro ai sensi dell’art. 18 co. 1 lettera b) del D.Lgs. 81/08 "
            "e s.m.i. (D.Lgs. 106/09) ha designato i seguenti lavoratori incaricati "
            "dell’attuazione delle misure di prevenzione incendi e lotta antincendio, di "
            "evacuazione, di salvataggio, di pronto soccorso e di gestione delle emergenze:",
        )
        for title, flag in (
            ("Addetti al Primo Soccorso", "ruolo_primo_soccorso"),
            ("Addetti alla prevenzione incendi e lotta antincendio", "ruolo_antincendio"),
        ):
            add_heading(doc, title, level=2)
            people = [p for p in persone if getattr(p, flag, False)]
            add_data_table(
                doc,
                ["Nominativo", "Mansione"],
                [[(p.nominativo or "—").upper(), (p.mansione or "—").upper()] for p in people]
                or [["—", "—"]],
            )
        page_break(doc)

    def _add_elenco_sostanze(self, doc, rows, sostanze, sostanze_by_id) -> None:
        add_heading(doc, "Elenco delle sostanze e prodotti utilizzati", level=1)
        # The products assessed, in scheda order; when nothing is assessed
        # yet, the azienda's whole inventory, so the list is never empty
        # while the survey holds products.
        ids = []
        for r in rows:
            if r.sostanza_id in sostanze_by_id and r.sostanza_id not in ids:
                ids.append(r.sostanza_id)
        listed = [sostanze_by_id[i] for i in ids] or sostanze
        add_data_table(
            doc,
            ["Sostanza / Prodotto", "Produttore / Distributore", "Attività"],
            [
                [(s.nome_prodotto or "—").upper(), (s.produttore or "—").upper(), (s.attivita_uso or "—").upper()]
                for s in listed
            ] or [["Nessuna sostanza chimica registrata.", "—", "—"]],
        )
        doc.add_paragraph("")
        add_body_paragraph(
            doc,
            "Le informazioni relative a livelli di esposizione e modalità e frequenza di "
            "uso sono contenute nelle schede di rischio allegate al presente documento.",
        )
        page_break(doc)

    def _add_classificazione(self, doc, rows, employees, sostanze_by_id) -> None:
        add_heading(doc, "Classificazione del livello di rischio", level=1)
        add_body_paragraph(
            doc,
            "Sulla base della valutazione dei rischi è stato stimato il livello di "
            "classificazione del rischio chimico ai sensi del D.Lgs. 81/08 e s.m.i. "
            "(D.Lgs. 106/09), e secondo le linee guida del modello descritto nei "
            "paragrafi precedenti per la Valutazione del Rischio Chimico. I risultati "
            "sono riepilogati nella tabella che segue.",
        )
        data = classification_rows(rows, employees, sostanze_by_id)
        if not data:
            _note(doc, "Nessuna scheda di rischio chimico registrata per questa azienda.")
            page_break(doc)
            return
        table = add_data_table(
            doc,
            ["Nominativo", "Mansione", "Sostanza / Prodotto", "Livello di rischio per la salute",
             "Livello di rischio per la sicurezza"],
            data,
            column_widths_cm=[3.0, 2.6, 4.4, 3.3, 3.3],
        )
        for row in table.rows[1:]:
            _level_fill(row.cells[3], row.cells[3].text)
            _level_fill(row.cells[4], row.cells[4].text)
        if any("*" in r[3] or "*" in r[4] for r in data):
            _note(doc, "* Alcune schede del lavoratore sono ancora da completare: il livello "
                       "riportato considera solo le schede già valutate.")
        page_break(doc)

    def _add_misure_generali(self, doc, blocks) -> None:
        add_heading(doc, "Misure e principi generali per la prevenzione dei rischi", level=1)
        render_blocks(doc, [b for b in blocks if b["kind"] != "table"])
        for block in blocks:
            if block["kind"] == "table":
                add_kv_table(doc, [(r[0]["t"], r[1]["t"] if len(r) > 1 else "") for r in block["rows"]],
                             width_label_cm=7.0, width_value_cm=9.5)
        page_break(doc)

    def _add_dichiarazione(self, doc, azienda, persone, generated_at) -> None:
        add_heading(doc, "Dichiarazione del Datore di Lavoro", level=1)
        ddl = next((p.nominativo for p in persone if p.ruolo_datore_lavoro and p.nominativo), None)
        sede = ", ".join(x for x in (
            (azienda.sede_legale_via or "").strip(),
            format_comune(None, azienda.sede_legale_citta, getattr(azienda, "provincia_legale", None)),
        ) if x and x != "—")
        add_body_paragraph(
            doc,
            f"Il/la sottoscritto/a, {(ddl or '____________________').upper()} in qualità di Datore "
            f"di Lavoro della {azienda.ragione_sociale or '____________________'}"
            + (f" con sede legale in {sede}" if sede else ""),
        )
        _centered_bold(doc, "D I C H I A R A")
        add_body_paragraph(
            doc,
            "che il procedimento sulla valutazione del rischio chimico ex Titolo IX Capo I "
            "D.Lgs. n. 81/2008 e s.m.i. (D.Lgs. 106/09) è stato aggiornato in collaborazione "
            "con il Servizio di Prevenzione e Protezione dai rischi, previa consultazione "
            "del Rappresentante dei Lavoratori per la Sicurezza.",
        )
        comune = format_comune(None, azienda.sede_legale_citta, getattr(azienda, "provincia_legale", None))
        add_body_paragraph(
            doc,
            f"{comune + ', ' if comune and comune != '—' else ''}lì {generated_at.strftime('%d/%m/%Y')}",
        )

        def first(flag: str) -> str:
            return next((p.nominativo for p in persone if getattr(p, flag, False) and p.nominativo), "—")

        add_signature_grid(doc, [
            ("Il Datore di Lavoro", first("ruolo_datore_lavoro")),
            ("Il Responsabile del S.P.P.", first("ruolo_rspp")),
            ("Il Medico Competente", first("ruolo_medico_competente")),
            ("Per consultazione - Il Rappresentante dei Lavoratori", first("ruolo_rls")),
        ])
        page_break(doc)

    def _add_schede(self, doc, rows, sostanze_by_id) -> None:
        add_heading(doc, "Allegati", level=1)
        add_body_paragraph(
            doc,
            "Schede di valutazione del rischio chimico relative ai prodotti utilizzati "
            "durante le normali attività lavorative.",
        )
        schede = [r for r in rows if r.sostanza_id in sostanze_by_id]
        if not schede:
            _note(doc, "Nessuna scheda di rischio chimico registrata per questa azienda.")
            return
        for n, row in enumerate(schede):
            page_break(doc)
            _centered_bold(doc, "ALLEGATO VALUTAZIONE DEL RISCHIO CHIMICO – SCHEDA DI RISCHIO –")
            add_scheda_table(doc, row, sostanze_by_id[row.sostanza_id])


def _hazard_text(sostanza) -> str:
    frasi = [f for f in (getattr(sostanza, "frasi_h", None) or []) if f]
    return "\n".join(frasi) if frasi else "Nessuna frase di pericolo"


def add_scheda_table(doc, row, sostanza):
    """N2O's 20-row scheda di rischio for one exposure row."""
    scored = is_scored(row)

    def v(value) -> str:
        return fmt_num(value) if scored else "—"

    table = doc.add_table(rows=0, cols=4)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    widths = (Cm(5.2), Cm(6.0), Cm(2.6), Cm(2.7))

    def label(cell, text):
        write_cell(cell, text, bold=True)
        shade_cell(cell, BRAND_SURFACE_HEX)

    def band(text):
        # A section band inside the scheda, in the header blue. Not a
        # w:tblHeader row: it must not repeat at the top of the next page.
        r = table.add_row()
        cell = r.cells[0].merge(r.cells[3])
        write_cell(cell, text, bold=True, color=HEADER_TEXT, align=WD_ALIGN_PARAGRAPH.CENTER)
        shade_cell(cell, BRAND_TABLE_HEADER_HEX)
        return r

    def pair(lbl, value):
        r = table.add_row()
        label(r.cells[0], lbl)
        write_cell(r.cells[1].merge(r.cells[3]), value)
        return r

    def quad(lbl, value, sym, num):
        r = table.add_row()
        label(r.cells[0], lbl)
        write_cell(r.cells[1], value)
        label(r.cells[2], sym)
        write_cell(r.cells[3], num, align=WD_ALIGN_PARAGRAPH.CENTER)
        return r

    pair("Sostanza/Prodotto:", (sostanza.nome_prodotto or "—").upper())
    pair("Produttore/Distributore:", (sostanza.produttore or "—").upper())
    pair("Attività:", (sostanza.attivita_uso or "—").upper())
    band("Esposizione per via inalatoria")
    pair("Metodo", "Valutazione Sostanze e prodotti")
    quad("Indice di Pericolo:", _hazard_text(sostanza), "P =", v(row.p_score))
    quad("Quantità in uso:", row.quantita_classe or "—", "q =", row.quantita_classe or "—")
    quad("Proprietà chimico – fisiche:", row.proprieta_fisiche or "—", "D =", v(row.d_ind))
    quad("Tipologia d’uso:", row.tipologia_uso or "—", "U =", v(row.u_ind))
    quad("Tipologia di controllo:", row.tipologia_controllo or "—", "C =", v(row.c_ind))
    quad("Tempo di esposizione:", row.tempo_esposizione or "—", "I =", v(row.i_ind))
    d_factor = (row.einal / row.i_ind) if scored and row.i_ind else None
    quad("Distanza in metri:", DISTANZA_TESTO.get(row.distanza_classe or "", row.distanza_classe or "—"),
         "d =", fmt_num(d_factor) if d_factor is not None else "—")
    r = table.add_row()
    label(r.cells[0], "Einal = I x d =")
    write_cell(r.cells[1], v(row.einal), align=WD_ALIGN_PARAGRAPH.CENTER)
    label(r.cells[2], "Rinal = P x Einal =")
    write_cell(r.cells[3], v(row.rinal), align=WD_ALIGN_PARAGRAPH.CENTER)

    band("Esposizione per via cutanea")
    if row.via_cutanea_applicabile:
        pair("Tipologia d’uso:", row.tipologia_uso or "—")
        pair("Livello di contatto cutaneo:", row.contatto_cutaneo or "—")
        r = table.add_row()
        label(r.cells[0], "Ecute =")
        write_cell(r.cells[1], v(row.ecute), align=WD_ALIGN_PARAGRAPH.CENTER)
        label(r.cells[2], "Rcute = P x Ecute =")
        write_cell(r.cells[3], v(row.rcute), align=WD_ALIGN_PARAGRAPH.CENTER)
        r = table.add_row()
        label(r.cells[0].merge(r.cells[2]), "Rcum = (Rinal^2 + Rcute^2)^1/2 =")
        write_cell(r.cells[3], v(row.rcum), align=WD_ALIGN_PARAGRAPH.CENTER)
    else:
        pair("Via cutanea:", "Non applicabile: nessun contatto cutaneo previsto")

    salute = (row.livello_salute or DA_COMPLETARE) if scored else DA_COMPLETARE
    sicurezza = (row.livello_sicurezza or DA_COMPLETARE) if scored else DA_COMPLETARE
    for lbl, value in (("Livello di rischio per la salute", salute),
                       ("Livello di rischio per la sicurezza", sicurezza)):
        r = table.add_row()
        label(r.cells[0].merge(r.cells[1]), lbl)
        cell = r.cells[2].merge(r.cells[3])
        write_cell(cell, value)
        _level_fill(cell, value)

    for tr in table.rows:
        for cell, width in zip(tr.cells, widths):
            cell.width = width
    set_table_borders(table)

    if getattr(row, "is_cancerogeno", False):
        _note(doc, "Attenzione: il prodotto contiene agenti cancerogeni o mutageni (Titolo IX "
                   "Capo II D.Lgs. 81/2008), esclusi dal calcolo dell’indice P: per essi non "
                   "esiste una soglia di rischio irrilevante e va effettuata la valutazione "
                   "specifica.")
    if not scored:
        _note(doc, "Scheda da completare: mancano dati di esposizione.")
    elif getattr(row, "zona", None):
        _note(doc, f"Zona di rischio secondo il criterio del modello: {row.zona}.")
    return table
