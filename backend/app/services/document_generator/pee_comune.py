"""PEE - Piano Gestione Emergenze variante Comune/Edificio."""

import logging
import os

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches
from sqlalchemy import func, select

from app.data.pee_procedures import (
    DEFAULT_TIPOLOGIA_ALLARME,
    NUE_LABEL,
    normalize_emergency_number,
)
from app.models.ambiente import Ambiente
from app.models.ambiente_foto import AmbienteFoto
from app.models.documento_generato import DocumentoGenerato
from app.services.document_generator.base import BaseDocumentGenerator
from app.services.document_generator.data_loader import load_pee
from app.services.document_generator.design import (
    add_back_cover,
    finish_document,
    setup_document,
)
from app.services.document_generator.docx_utils import (
    scrub_body,
    strip_body_images,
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

logger = logging.getLogger(__name__)


async def _find_planimetria_path(db, azienda_id) -> str | None:
    """Locate a planimetria photo among ambienti_foto (US-4.1 AC3).

    Returns ``None`` in fixture/test mode where ``db`` is None so the test
    runner can exercise the placeholder branch without a live session.
    """
    if db is None:
        return None
    stmt = (
        select(AmbienteFoto)
        .join(Ambiente, Ambiente.id == AmbienteFoto.ambiente_id)
        .where(Ambiente.azienda_id == azienda_id)
        .where(func.lower(AmbienteFoto.filename).like("%planimetria%"))
        .order_by(AmbienteFoto.created_at.desc())
        .limit(1)
    )
    result = await db.execute(stmt)
    row = result.scalar_one_or_none()
    if row is None or not row.file_path or not os.path.exists(row.file_path):
        return None
    return row.file_path

TEMPLATE = TEMPLATES_DIR / "PIANO GESTIONE EMERGENZE - COMUNE.docx"
TIPO_DOC = "pee_comune"
DOC_TITLE = "Piano di Gestione delle Emergenze"

# The kit cover carries what the donor's own cover said (wording from
# draft PR #82).
COVER = {
    "title": "Piano di gestione delle emergenze",
    "eyebrow": "Gestione delle emergenze",
    "legal_basis": "ai sensi dell'art. 46 del D.Lgs. 81/2008 e s.m.i. e del D.M. 02/09/2021",
}


class PeeComuneGenerator(BaseDocumentGenerator):
    async def generate(self) -> str:
        data = await self.load_data()
        azienda = data["azienda"]
        generated_at = data["generated_at"]
        pee = await load_pee(self.db, self.azienda_id, tipo="comune") or await load_pee(self.db, self.azienda_id, tipo="azienda")

        if TEMPLATE.exists():
            doc = Document(str(TEMPLATE))
            # The donor's cover (a photo of the parish church over its
            # identity and revision forms) runs up to the index; the kit
            # cover takes its place once the body is complete (spec
            # 2026-11-10 §4.4).
            strip_donor_cover(doc, stop_text="Indice")
            replace_placeholders(doc, {"RAGIONE SOCIALE": azienda.ragione_sociale or "", "[AZIENDA]": azienda.ragione_sociale or ""})
            # Audit 2026-09-03: the template is a parish's emergency plan.
            # Remove every donor picture and name; the plan's structure is
            # still the donor's and is flagged for a rebuild.
            _citta = (getattr(azienda, 'sede_legale_citta', None) or '').strip()
            scrub_body(doc, {
                'PARROCCHIA SAN MAJOLO ABATE': azienda.ragione_sociale or '',
                'Parrocchia San Majolo, Abate': azienda.ragione_sociale or '',
                'Parrocchia San Majolo': azienda.ragione_sociale or '',
                'San Majolo': '',
                'Albignano': _citta,
                'dalla Parrocchia': "dall'Azienda",
                'della Parrocchia': "dell'Azienda",
                'la Parrocchia': "l'Azienda",
                'Parrocchia': 'Azienda',
                'madonnina-parrocchia': 'azienda',
            })
            strip_body_images(doc)
        else:
            doc = Document()
            setup_document(doc, profile="attachment")

        page_break(doc)
        add_heading(doc, f"PIANO DI EMERGENZA EDIFICIO - {azienda.ragione_sociale}", level=1)
        add_kv_table(doc, [
            ("Azienda riferimento", azienda.ragione_sociale or ""),
            ("Sede", format_sede(azienda, "legale")),
            ("Data emissione", generated_at.strftime("%d/%m/%Y")),
            ("Tipo", "Edificio multi-tenant"),
        ])

        add_heading(doc, "Obiettivo", level=2)
        add_paragraph(doc, "Il presente piano descrive la gestione coordinata delle emergenze in edificio condiviso, con attribuzione di ruoli e procedure tra le diverse aziende occupanti e l'amministratore condominiale.")

        tipologia_allarme = (
            (pee.tipologia_allarme if pee else None) or DEFAULT_TIPOLOGIA_ALLARME
        )
        if pee:
            add_heading(doc, "Numeri di emergenza", level=2)
            # NUE reform: legacy national emergency numbers render as 112.
            tel = pee.telefoni_emergenza or {NUE_LABEL: "112"}
            add_data_table(
                doc,
                ["Ente/Ruolo", "Numero"],
                [[k, normalize_emergency_number(v)] for k, v in tel.items()],
            )
            add_paragraph(
                doc,
                "Tutte le chiamate di soccorso confluiscono nel Numero Unico di "
                "Emergenza (NUE) 112.",
                italic=True,
            )
            add_heading(doc, "Coordinamento emergenze", level=2)
            add_kv_table(doc, [
                ("Coordinatore emergenza", pee.coordinatore_emergenza or "—"),
                ("Tipologia di allarme", tipologia_allarme),
                ("Punto di raccolta", pee.punto_raccolta or "—"),
                ("Vie di fuga", pee.vie_fuga or "—"),
            ])

        add_heading(doc, "Procedure comuni multi-tenant", level=2)
        add_paragraph(doc, f"In caso di attivazione dell'allarme generale dell'edificio ({tipologia_allarme}), tutte le aziende interrompono le attività, attivano il proprio coordinatore locale e procedono all'evacuazione verso il punto di raccolta condominiale.")

        # Planimetria (US-4.1 AC3): embed the uploaded floor plan if one exists,
        # otherwise a placeholder. Condominial buildings tend to share a single
        # planimetry across occupants so we look on the same azienda photo set.
        add_heading(doc, "Planimetria di emergenza edificio", level=2)
        planimetria_path = await _find_planimetria_path(self.db, self.azienda_id)
        if planimetria_path:
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = p.add_run()
            try:
                run.add_picture(planimetria_path, width=Inches(6.0))
            except Exception:
                logger.exception(
                    "Failed to embed planimetria for azienda %s", self.azienda_id
                )
                add_paragraph(
                    doc,
                    "Inserire planimetria (immagine allegata non leggibile).",
                    italic=True,
                )
            add_paragraph(
                doc,
                "Planimetria generale dell'edificio con percorsi di esodo e punto di raccolta.",
                italic=True,
            )
        else:
            add_paragraph(doc, "Inserire planimetria", italic=True)

        add_heading(doc, "Manutenzione dei presidi comuni", level=2)
        add_paragraph(doc, "Gli impianti antincendio comuni (rivelazione, idranti, porte REI) sono manutenuti dall'amministratore condominiale con cadenza almeno semestrale e documentazione conservata a disposizione.")

        version = await self._next_version()
        output_dir = self._get_output_dir()
        slug = slugify(azienda.ragione_sociale or "azienda")
        filepath = os.path.join(output_dir, f"{TIPO_DOC}_{slug}_v{version}.docx")
        # The kit's look on the donor (spec 2026-11-10 §4.4): its cover,
        # Arial at the donor's own sizes, the back cover.
        insert_kit_cover_at_top(
            doc,
            art_key="cover_pee",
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
        return await self.resolve_version([TIPO_DOC, "PEE_COMUNE"])
