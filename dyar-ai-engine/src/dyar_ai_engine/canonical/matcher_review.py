"""Score high-impact candidates for owner review. Never confirms a mapping."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import joblib
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font

from dyar_ai_engine.canonical.mapping import Pair, SourceItem
from dyar_ai_engine.external.semantic_match import expand_terminology, specification_blocks


def score_pair_texts(
    left: str,
    right: str,
    *,
    unit_a: str | None,
    unit_b: str | None,
    artifact: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    blocked = specification_blocks(left, unit_a, right, unit_b)
    if artifact is None:
        expanded = expand_terminology(left), expand_terminology(right)
        overlap = len(set(expanded[0].split()) & set(expanded[1].split()))
        score = min(1.0, overlap / 8.0) if overlap else 0.0
        decision = "unmatched"
        reason = blocked or ("below_threshold" if score < 0.5 else "uncertain")
        if blocked:
            reason = blocked
        return {
            "score": round(score, 6),
            "decision": decision,
            "reason": reason,
            "blocked": blocked,
            "auto_approved": False,
        }
    vectorizer = artifact["vectorizer"]
    threshold = float(artifact.get("threshold") or 0.71)
    from dyar_ai_engine.external.semantic_match import decide, score_pair

    result = score_pair(
        left,
        right,
        unit_a=unit_a,
        unit_b=unit_b,
        vectorizer=vectorizer,
    )
    decision, reason = decide(float(result["score"]), result["blocked"], threshold)
    return {
        **result,
        "decision": decision,
        "reason": reason,
        "auto_approved": False,
    }


def load_matcher(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    loaded = joblib.load(path)
    if not isinstance(loaded, dict) or "vectorizer" not in loaded:
        return None
    return loaded


def score_candidates(
    items: Mapping[str, SourceItem],
    pairs: Sequence[Pair],
    *,
    matcher: Mapping[str, Any] | None,
) -> list[dict[str, Any]]:
    out = []
    for pair in pairs:
        left, right = items[pair.left], items[pair.right]
        scored = score_pair_texts(
            left.description,
            right.description,
            unit_a=left.unit,
            unit_b=right.unit,
            artifact=matcher,
        )
        out.append(
            {
                "pair_id": pair.pair_id,
                "left": left.description,
                "right": right.description,
                "unit_a": left.unit,
                "unit_b": right.unit,
                "lexical_reason": pair.reason,
                **scored,
            }
        )
    return out


def append_matcher_sheet(workbook_path: Path, rows: Sequence[Mapping[str, Any]]) -> Path:
    """Add a matcher-evidence sheet. Candidate decisions stay empty."""
    book = load_workbook(workbook_path) if workbook_path.is_file() else Workbook()
    title = "مطابقة معجمية"
    if title in book.sheetnames:
        del book[title]
    sheet = book.create_sheet(title)
    sheet.sheet_view.rightToLeft = True
    headers = (
        "معرف",
        "الوصف الأول",
        "الوصف الثاني",
        "الدرجة",
        "القرار الآلي",
        "السبب",
        "اعتماد تلقائي",
    )
    for column, header in enumerate(headers, 1):
        cell = sheet.cell(1, column, header)
        cell.font = Font(bold=True)
        cell.alignment = Alignment(horizontal="center", readingOrder=2)
    for index, row in enumerate(rows, 2):
        sheet.cell(index, 1, row["pair_id"])
        sheet.cell(index, 2, row["left"])
        sheet.cell(index, 3, row["right"])
        sheet.cell(index, 4, row["score"])
        sheet.cell(index, 5, "غير معتمد")
        sheet.cell(index, 6, row["reason"])
        sheet.cell(index, 7, "لا")
    book.save(workbook_path)
    return workbook_path
