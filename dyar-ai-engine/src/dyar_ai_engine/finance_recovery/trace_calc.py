"""Sheet evaluator that also records which stored cells a result depends on."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from dyar_ai_engine.etl.safe_calc import (
    _CELL,
    _RANGE,
    CalcResult,
    SheetCalc,
    cell_coord,
    col_letters_to_index,
)
from dyar_ai_engine.schema.values import Presence

Cell = tuple[int, int]


@dataclass(frozen=True)
class Resolved:
    """`value` is None unless every dependency resolved without a cached result."""

    value: Decimal | None
    cell: str
    formula: bool
    blank_operands: tuple[str, ...] = ()

    @property
    def complete(self) -> bool:
        return self.value is not None and not self.blank_operands


class TraceCalc(SheetCalc):
    """Never given a cached sheet, so a cached value cannot become an operand."""

    def __init__(self, formula_sheet: Any) -> None:
        super().__init__(formula_sheet, cache_sheet=None)
        self._active: list[Cell] = []
        self._scalar_refs: dict[Cell, set[Cell]] = {}
        self._range_refs: dict[Cell, set[Cell]] = {}

    def _eval_cell(self, column: int, row: int) -> CalcResult:
        self._active.append((column, row))
        try:
            return super()._eval_cell(column, row)
        finally:
            self._active.pop()

    def resolve_ref(self, token: str) -> Decimal:
        match = _CELL.match(token.replace("$", ""))
        if match and self._active:
            target = (col_letters_to_index(match.group(1)), int(match.group(2)))
            self._scalar_refs.setdefault(self._active[-1], set()).add(target)
        return super().resolve_ref(token)

    def resolve_range(self, token: str) -> list[Decimal]:
        match = _RANGE.match(token.replace("$", ""))
        if match and self._active:
            columns = sorted(col_letters_to_index(match.group(i)) for i in (1, 3))
            rows = sorted(int(match.group(i)) for i in (2, 4))
            owner = self._range_refs.setdefault(self._active[-1], set())
            for row in range(rows[0], min(rows[1], rows[0] + 5000) + 1):
                owner.update((column, row) for column in range(columns[0], columns[1] + 1))
        return super().resolve_range(token)

    def resolve(self, column: int | None, row: int) -> Resolved | None:
        """None means the cell itself is blank. Blank is never reported as zero."""
        if not column:
            return None
        raw = self.formula_sheet.cell(row, column).value
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            return None
        observed = self.observed(column, row)
        numeric = observed.presence in {Presence.PRESENT, Presence.ZERO}
        return Resolved(
            value=observed.value if numeric else None,
            cell=cell_coord(column, row),
            formula=isinstance(raw, str) and raw.startswith("="),
            blank_operands=tuple(
                cell_coord(*cell) for cell in sorted(self._blank_scalars((column, row)))
            ),
        )

    def summed_rows(self, column: int, row: int) -> set[Cell]:
        """Cells inside the ranges that this one formula sums directly."""
        self.value(column, row)
        return set(self._range_refs.get((column, row), set()))

    def _blank_scalars(self, start: Cell) -> set[Cell]:
        seen: set[Cell] = set()
        blanks: set[Cell] = set()
        queue = [start]
        while queue:
            cell = queue.pop()
            if cell in seen:
                continue
            seen.add(cell)
            for target in self._scalar_refs.get(cell, ()):
                if self.formula_sheet.cell(target[1], target[0]).value is None:
                    blanks.add(target)
                queue.append(target)
            queue.extend(self._range_refs.get(cell, ()))
        return blanks
