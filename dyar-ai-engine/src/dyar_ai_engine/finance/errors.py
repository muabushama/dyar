"""Financial engine errors. Incomplete records are never verified."""


class FinanceError(ValueError):
    """Base error for the deterministic financial engine."""


class IncompleteRecordError(FinanceError):
    """Raised when a caller tries to mark an incomplete record as verified."""


class DoubleCountError(FinanceError):
    """Raised when the same economic event would be counted twice."""
