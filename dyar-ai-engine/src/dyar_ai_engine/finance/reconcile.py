"""Compare engine totals to reviewed historical references. Exact Decimal equality."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.finance.results import Mismatch
from dyar_ai_engine.finance.rounding import money_text, quantize_money
from dyar_ai_engine.finance.types import FinanceCertificate


def reconcile(
    cert: FinanceCertificate,
    *,
    contracted: Decimal | None,
    executed: Decimal | None,
    categories: dict[str, Decimal],
    deductions: Decimal | None,
    net: Decimal | None,
    remaining: Decimal | None,
    paid: Decimal | None,
) -> list[Mismatch]:
    ref = cert.reference
    mismatches: list[Mismatch] = []
    _field(mismatches, "contracted_total", contracted, ref.contracted_total)
    _field(mismatches, "executed_this_period", executed, ref.executed_this_period)
    _field(mismatches, "deductions", deductions, ref.deductions)
    _field(mismatches, "net_this_certificate", net, ref.net_this_certificate)
    _field(mismatches, "remaining_balance", remaining, ref.remaining_balance)
    _field(mismatches, "paid", paid, ref.paid)
    for name, expected in ref.category_totals.items():
        _field(mismatches, f"category:{name}", categories.get(name), expected)
    return mismatches


def _field(
    mismatches: list[Mismatch],
    field: str,
    computed: Decimal | None,
    expected: Decimal | None,
) -> None:
    if expected is None:
        return
    if computed is None:
        mismatches.append(
            Mismatch(
                field=field,
                computed=None,
                reference=money_text(expected),
                detail="computed missing; cannot match a reference total",
            )
        )
        return
    if quantize_money(computed) != quantize_money(expected):
        mismatches.append(
            Mismatch(
                field=field,
                computed=money_text(computed),
                reference=money_text(expected),
                detail="exact arithmetic mismatch",
            )
        )
