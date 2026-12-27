"""Quantity surveying errors. Missing sizes stay missing."""


class QuantityError(RuntimeError):
    """Quantity engine failure."""


class QuantityPolicyError(QuantityError):
    """Policy or unit mismatch."""
