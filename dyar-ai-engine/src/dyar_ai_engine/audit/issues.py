"""Issue taxonomy. Sanitized summaries expose codes and counts, not values."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from enum import StrEnum


class IssueCode(StrEnum):
    MISSING_PROJECT_INFO = "missing_project_info"
    MISSING_2D_PDF = "missing_2d_pdf"
    MISSING_3D_PDF = "missing_3d_pdf"
    MISSING_XLSX_CERTIFICATE = "missing_xlsx_certificate"
    MISSING_ORIGINAL_BOQ = "missing_original_boq"
    MISSING_PRICE_DATE = "missing_price_date"
    MISSING_SCALE = "missing_scale"
    FORMULA_WITHOUT_CACHE = "formula_without_cache"
    CACHED_FORMULA_UNTRUSTED = "cached_formula_untrusted"
    MERGED_CELLS = "merged_cells"
    UNIT_INCONSISTENCY = "unit_inconsistency"
    SUSPICIOUS_CALC = "suspicious_calc"
    POST_CONSTRUCTION = "post_construction_info"
    TARGET_LEAKAGE = "target_leakage"
    INCOMPLETE_SCOPE = "incomplete_scope"
    DUPLICATE_PROJECT = "duplicate_project"
    UNREADABLE_PDF = "unreadable_pdf"
    NO_FORMULAS = "no_formulas"
    INTEGRITY_MISMATCH = "integrity_mismatch"


@dataclass(frozen=True)
class Issue:
    code: IssueCode
    anon_id: str
    role: str
    detail: str


def count_codes(issues: list[Issue]) -> dict[str, int]:
    counter = Counter(str(issue.code) for issue in issues)
    return dict(sorted(counter.items()))
