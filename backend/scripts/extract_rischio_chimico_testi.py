"""Extract the static chapters of N2O's chemical-risk annex model into
``app/data/rischio_chimico_testi.json`` for the ALLEGATO_RISCHIO_CHIMICO
generator.

Source: Luca's ``Rischio_ChimTel_00546_10.2026.docx`` (WeTransfer of
2026-12-15). Only the chapters that do not depend on the client are kept:
the premessa, both methodology chapters (health and safety, with their
score tables and matrices), the storage advice, the incompatibility table
and the maintenance chapter. Anagrafica, workers, substances, results and
the declaration are generated from the survey instead, so no client data
from the model reaches the JSON.

Usage:
    python -m scripts.extract_rischio_chimico_testi <model.docx>
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn

OUT = Path(__file__).resolve().parent.parent / "app" / "data" / "rischio_chimico_testi.json"

# Chapter title in the model -> key, in document order. A chapter runs to the
# next heading of style atitolo1.
CHAPTERS = {
    "Premessa": "premessa",
    "Modello per la valutazione del rischio per la salute": "modello_salute",
    "Modello per la valutazione del rischio per la sicurezza": "modello_sicurezza",
    "Misure e principi generali per la prevenzione dei rischi": "misure_generali",
    "Indicazioni pratiche per l’immagazzinamento in sicurezza di prodotti chimici pericolosi": "immagazzinamento",
    "Incompatibilità di alcune sostanze": "incompatibilita",
    "Attività di manutenzione": "manutenzione",
}

STYLE_KIND = {
    "atitolo3": "h2",
    "apuntato": "bullet",
    "atabellacentrat": "formula",
}

# Symbol-font glyphs the model types as Latin-1 look-alikes.
FIXES = {"concentrazione ³ 0,1%": "concentrazione ≥ 0,1%", "score ³ 8": "score ≥ 8", "valore limited’esposizione": "valore limite d’esposizione"}


def _text(el) -> str:
    parts = []
    for node in el.iter(qn("w:t"), qn("w:br"), qn("w:tab")):
        if node.tag == qn("w:t"):
            parts.append(node.text or "")
        elif node.tag == qn("w:br"):
            parts.append("\n")
        else:
            parts.append(" ")
    text = "".join(parts)
    text = re.sub(r"[  ]+", " ", text)
    text = "\n".join(line.strip() for line in text.split("\n"))
    for bad, good in FIXES.items():
        text = text.replace(bad, good)
    return text.strip()


def _style(el) -> str:
    st = el.find(f"{qn('w:pPr')}/{qn('w:pStyle')}")
    return st.get(qn("w:val")) if st is not None else ""


def _table(el) -> list[list[dict]]:
    rows = []
    for tr in el.findall(qn("w:tr")):
        row = []
        for tc in tr.findall(qn("w:tc")):
            pr = tc.find(qn("w:tcPr"))
            span = 1
            vmerge = None
            if pr is not None:
                gs = pr.find(qn("w:gridSpan"))
                if gs is not None:
                    span = int(gs.get(qn("w:val")))
                vm = pr.find(qn("w:vMerge"))
                if vm is not None:
                    vmerge = vm.get(qn("w:val")) or "continue"
            paras = [_text(p) for p in tc.findall(qn("w:p"))]
            cell = {"t": "\n".join(p for p in paras if p)}
            if span > 1:
                cell["span"] = span
            if vmerge:
                cell["vmerge"] = vmerge
            row.append(cell)
        rows.append(row)
    return rows


def extract(path: Path) -> dict:
    doc = Document(str(path))
    chapters: dict[str, list[dict]] = {}
    current: list[dict] | None = None
    for el in doc.element.body:
        if el.tag == qn("w:p"):
            style = _style(el)
            text = _text(el)
            if style == "atitolo1":
                key = CHAPTERS.get(text)
                current = chapters.setdefault(key, []) if key else None
                continue
            if current is None:
                continue
            if el.findall(f".//{qn('w:drawing')}"):
                current.append({"kind": "image", "name": "volatilita_liquidi"})
            if not text:
                continue
            kind = STYLE_KIND.get(style, "p")
            if kind == "p" and text.isupper() and len(text) < 60:
                kind = "h3"
            current.append({"kind": kind, "text": text})
        elif el.tag == qn("w:tbl") and current is not None:
            rows = _table(el)
            if el.findall(f".//{qn('w:drawing')}"):
                current.append({"kind": "caption", "text": rows[0][0]["t"]})
                current.append({"kind": "image", "name": "volatilita_liquidi"})
                continue
            current.append({"kind": "table", "rows": rows})
    missing = set(CHAPTERS.values()) - set(chapters)
    if missing:
        raise SystemExit(f"Chapters not found: {sorted(missing)}")
    return {"source": path.name, "chapters": {k: chapters[k] for k in CHAPTERS.values()}}


if __name__ == "__main__":
    data = extract(Path(sys.argv[1]))
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(OUT, {k: len(v) for k, v in data["chapters"].items()})
