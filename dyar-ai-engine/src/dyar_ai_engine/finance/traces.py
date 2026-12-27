"""Every financial result carries a calculation trace."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.finance.rounding import ROUNDING_NAME, money_text
from dyar_ai_engine.money import parse_money

TraceStatus = Literal["complete", "incomplete", "blocked"]


class TraceStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    op: str
    inputs: dict[str, str]
    output: str | None


class CalculationTrace(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result_id: str
    expression: str
    operands: dict[str, str] = Field(default_factory=dict)
    steps: list[TraceStep] = Field(default_factory=list)
    result: str | None = None
    status: TraceStatus
    rounding: str = ROUNDING_NAME
    notes: str = ""


def dec_text(value: Decimal) -> str:
    return format(parse_money(value), "f")


class TraceBuilder:
    def __init__(self, result_id: str, expression: str) -> None:
        self.result_id = result_id
        self.expression = expression
        self.operands: dict[str, str] = {}
        self.steps: list[TraceStep] = []
        self.notes: list[str] = []

    def operand(self, name: str, value: Decimal | None) -> None:
        self.operands[name] = "missing" if value is None else dec_text(value)

    def note(self, text: str) -> None:
        self.notes.append(text)

    def step(self, op: str, output: Decimal | None, **inputs: Decimal | None) -> None:
        payload = {key: "missing" if val is None else dec_text(val) for key, val in inputs.items()}
        self.steps.append(
            TraceStep(op=op, inputs=payload, output=None if output is None else dec_text(output))
        )

    def complete(self, amount: Decimal) -> CalculationTrace:
        return CalculationTrace(
            result_id=self.result_id,
            expression=self.expression,
            operands=self.operands,
            steps=self.steps,
            result=money_text(amount),
            status="complete",
            notes="; ".join(self.notes),
        )

    def incomplete(self, reason: str) -> CalculationTrace:
        self.note(reason)
        return CalculationTrace(
            result_id=self.result_id,
            expression=self.expression,
            operands=self.operands,
            steps=self.steps,
            result=None,
            status="incomplete",
            notes="; ".join(self.notes),
        )

    def blocked(self, reason: str) -> CalculationTrace:
        self.note(reason)
        return CalculationTrace(
            result_id=self.result_id,
            expression=self.expression,
            operands=self.operands,
            steps=self.steps,
            result=None,
            status="blocked",
            notes="; ".join(self.notes),
        )
