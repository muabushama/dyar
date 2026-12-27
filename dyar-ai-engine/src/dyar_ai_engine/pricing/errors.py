"""Pricing errors. Current market prices are never invented."""


class PricingError(RuntimeError):
    """Price-book failure."""


class HoldoutPriceError(PricingError):
    """Historical rates from holdout / non-permitted projects are blocked."""


class UnapprovedPriceError(PricingError):
    """Draft prices cannot be used as approved current rates."""
