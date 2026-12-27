"""Phase 2 deterministic financial engine. Decimal only. No Excel formula eval."""

from dyar_ai_engine.finance.engine import run_certificate, run_synthetic_goldens
from dyar_ai_engine.finance.errors import DoubleCountError, FinanceError, IncompleteRecordError

__all__ = [
    "DoubleCountError",
    "FinanceError",
    "IncompleteRecordError",
    "run_certificate",
    "run_synthetic_goldens",
]
