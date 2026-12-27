"""Quantity formula traces. Amounts stay Decimal; missing stays missing."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from dyar_ai_engine.money import parse_money

QTY_QUANTUM = Decimal("0.01")


def quantize_qty(amount: Decimal) -> Decimal:
    return parse_money(amount).quantize(QTY_QUANTUM, rounding=ROUND_HALF_UP)


def qty_text(amount: Decimal | None) -> str:
    if amount is None:
        return "missing"
    return format(quantize_qty(amount), "f")


class TraceSink:
    def __init__(self, expression: str) -> None:
        self.expression = expression
        self.operands: dict[str, str] = {}
        self.steps: list[dict[str, str]] = []
        self.notes: list[str] = []

    def operand(self, name: str, value: Decimal | None) -> None:
        self.operands[name] = qty_text(value)

    def note(self, text: str) -> None:
        self.notes.append(text)

    def step(self, op: str, output: Decimal | None, **inputs: Decimal | None) -> None:
        payload = {key: qty_text(val) for key, val in inputs.items()}
        payload["op"] = op
        payload["output"] = qty_text(output)
        self.steps.append(payload)

    def status(self, complete: bool) -> str:
        return "complete" if complete else "incomplete"

    def joined_notes(self) -> str:
        return "; ".join(self.notes)
