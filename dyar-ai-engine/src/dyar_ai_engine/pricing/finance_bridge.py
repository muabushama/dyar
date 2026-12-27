"""Fill missing finance-line cost rates from quotes. Never copies selling → contract."""

from __future__ import annotations

from dyar_ai_engine.finance.types import FinanceCertificate, FinanceLine, PricingMode
from dyar_ai_engine.pricing.types import PriceQuote


def apply_quotes_to_certificate(
    cert: FinanceCertificate, quotes: dict[str, PriceQuote]
) -> FinanceCertificate:
    """Attach material/labor costs onto lines that still have missing rates."""
    updated = cert.model_copy(deep=True)
    updated.lines = [_fill(line, quotes.get(line.line_id)) for line in updated.lines]
    updated.contracted_lines = [
        _fill(line, quotes.get(line.line_id)) for line in updated.contracted_lines
    ]
    return updated


def _fill(line: FinanceLine, quote: PriceQuote | None) -> FinanceLine:
    if quote is None or quote.match == "unknown_manual":
        return line
    if quote.stale:
        return line
    patched = line.model_copy()
    if line.pricing_mode is PricingMode.SUPPLY_AND_INSTALL:
        if patched.supply_rate is None:
            patched.supply_rate = quote.material_cost
        if patched.install_rate is None:
            patched.install_rate = quote.labor_cost
    elif line.pricing_mode is PricingMode.SUPPLY_ONLY and patched.unit_rate is None:
        patched.unit_rate = quote.material_cost
    elif line.pricing_mode is PricingMode.INSTALLATION_ONLY and patched.unit_rate is None:
        patched.unit_rate = quote.labor_cost
    return patched
