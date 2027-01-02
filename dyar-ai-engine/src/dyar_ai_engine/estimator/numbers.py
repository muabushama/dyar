"""Parse estimator numbers. Blank stays unknown. Ambiguous commas are refused."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from dyar_ai_engine.estimator.types import EstimatorError
from dyar_ai_engine.etl.textnorm import _ARABIC_DIGITS

_PLAIN = re.compile(r"^[0-9]+(?:\.[0-9]+)?$")


def parse_optional_number(text: str, *, field_ar: str) -> Decimal | None:
    raw = (text or "").strip().translate(_ARABIC_DIGITS).replace("٫", ".").replace(" ", "")
    if raw == "":
        return None
    if "," in raw or "،" in raw:
        raise EstimatorError(
            f"الرقم في «{field_ar}» يحتوي فاصلة. اكتب الرقم بدون فواصل الآلاف، "
            "واستخدم النقطة للكسر إن لزم."
        )
    if raw.startswith("-"):
        raise EstimatorError(f"«{field_ar}» لا يقبل قيمة سالبة.")
    if not _PLAIN.fullmatch(raw):
        raise EstimatorError(f"«{field_ar}» ليس رقماً صالحاً.")
    try:
        value = Decimal(raw)
    except InvalidOperation as exc:
        raise EstimatorError(f"«{field_ar}» ليس رقماً صالحاً.") from exc
    if not value.is_finite():
        raise EstimatorError(f"«{field_ar}» ليس رقماً صالحاً.")
    return value
