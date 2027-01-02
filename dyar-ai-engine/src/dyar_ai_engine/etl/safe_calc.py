"""Safe sheet-local Excel formula evaluation. No macros, no external links."""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

from dyar_ai_engine.schema.values import ObservedDecimal, Presence, parse_observed

Provenance = Literal[
    "independent_calc",
    "cached_unverified",
    "stored_number",
    "unknown",
    "unsupported",
]

_CELL = re.compile(r"^\$?([A-Za-z]{1,3})\$?(\d{1,7})$")
_RANGE = re.compile(
    r"^\$?([A-Za-z]{1,3})\$?(\d{1,7}):\$?([A-Za-z]{1,3})\$?(\d{1,7})$"
)
_UNSUPPORTED = re.compile(
    r"[!\[]|INDIRECT|OFFSET|HYPERLINK|WEBSERVICE|MACRO|CALL|REGISTER",
    re.IGNORECASE,
)
_FUNCS = frozenset(
    {
        "SUM",
        "ROUND",
        "IF",
        "ABS",
        "MIN",
        "MAX",
        "AVERAGE",
        "INT",
        "COUNT",
        "COUNTA",
        "PRODUCT",
        "AND",
        "OR",
        "N",
        "VALUE",
        "IFERROR",
        "IFNA",
        "ROUNDUP",
        "ROUNDDOWN",
        "ISERROR",
    }
)


class FormulaError(ValueError):
    """Formula cannot be evaluated independently."""


@dataclass
class CalcResult:
    observed: ObservedDecimal
    provenance: Provenance
    detail: str


def col_letters_to_index(letters: str) -> int:
    value = 0
    for char in letters.upper():
        value = value * 26 + (ord(char) - 64)
    return value


def index_to_col_letters(index: int) -> str:
    letters = []
    remaining = index
    while remaining:
        remaining, rem = divmod(remaining - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))


def cell_coord(column: int, row: int) -> str:
    return f"{index_to_col_letters(column)}{row}"


class SheetCalc:
    """Evaluate formulas on one worksheet using formula cells + optional cache."""

    def __init__(self, formula_sheet: Any, cache_sheet: Any | None = None) -> None:
        self.formula_sheet = formula_sheet
        self.cache_sheet = cache_sheet
        self._stack: set[tuple[int, int]] = set()
        self._memo: dict[tuple[int, int], CalcResult] = {}

    def value(self, column: int | None, row: int) -> CalcResult:
        if not column:
            return CalcResult(parse_observed(None), "unknown", "no-column")
        key = (column, row)
        if key in self._memo:
            return self._memo[key]
        if key in self._stack:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original="circular"),
                "unsupported",
                "circular",
            )
        self._stack.add(key)
        try:
            result = self._eval_cell(column, row)
        finally:
            self._stack.remove(key)
        self._memo[key] = result
        return result

    def observed(self, column: int | None, row: int) -> ObservedDecimal:
        return self.value(column, row).observed

    def _eval_cell(self, column: int, row: int) -> CalcResult:
        raw = self.formula_sheet.cell(row, column).value
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            return CalcResult(parse_observed(None), "unknown", "empty")
        if isinstance(raw, str) and raw.startswith("="):
            return self._eval_formula(raw, column, row)
        observed = _stored_number(raw)
        return CalcResult(observed, "stored_number", "stored")

    def _eval_formula(self, formula: str, column: int, row: int) -> CalcResult:
        body = formula[1:].strip()
        if not body:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original=formula),
                "unsupported",
                "empty-formula",
            )
        if _UNSUPPORTED.search(body):
            return self._cached_fallback(column, row, formula, "external-or-volatile")
        try:
            number = Parser(body, self).parse()
        except (FormulaError, InvalidOperation, ZeroDivisionError, RecursionError):
            return self._cached_fallback(column, row, formula, "eval-failed")
        observed = parse_observed(number)
        return CalcResult(observed, "independent_calc", formula)

    def _cached_fallback(
        self, column: int, row: int, formula: str, reason: str
    ) -> CalcResult:
        if self.cache_sheet is None:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original=formula),
                "unsupported",
                reason,
            )
        cached = self.cache_sheet.cell(row, column).value
        if cached is None:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original=formula),
                "unsupported",
                reason,
            )
        try:
            observed = _stored_number(cached)
        except ValueError:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original=formula),
                "unsupported",
                reason,
            )
        if observed.presence in {Presence.MISSING, Presence.UNKNOWN}:
            return CalcResult(
                ObservedDecimal(presence=Presence.UNKNOWN, original=formula),
                "unsupported",
                reason,
            )
        # Keep value unknown in the independent ObservedDecimal; callers that
        # need cache must read provenance. Do not treat cache as independent.
        return CalcResult(
            ObservedDecimal(presence=Presence.UNKNOWN, original=f"cached:{reason}"),
            "cached_unverified",
            reason,
        )

    def resolve_ref(self, token: str) -> Decimal:
        match = _CELL.match(token.replace("$", ""))
        if not match:
            raise FormulaError(f"bad-ref:{token}")
        column = col_letters_to_index(match.group(1))
        row = int(match.group(2))
        result = self.value(column, row)
        if result.observed.presence is Presence.ZERO:
            return Decimal("0")
        if result.observed.presence is Presence.PRESENT and result.observed.value is not None:
            return result.observed.value
        if result.observed.presence is Presence.MISSING:
            return Decimal("0")
        raise FormulaError(f"unresolved-ref:{token}")

    def resolve_range(self, token: str) -> list[Decimal]:
        match = _RANGE.match(token.replace("$", ""))
        if not match:
            raise FormulaError(f"bad-range:{token}")
        c1 = col_letters_to_index(match.group(1))
        r1 = int(match.group(2))
        c2 = col_letters_to_index(match.group(3))
        r2 = int(match.group(4))
        lo_c, hi_c = min(c1, c2), max(c1, c2)
        lo_r, hi_r = min(r1, r2), max(r1, r2)
        if (hi_c - lo_c + 1) * (hi_r - lo_r + 1) > 5000:
            raise FormulaError("range-too-large")
        values: list[Decimal] = []
        for row in range(lo_r, hi_r + 1):
            for column in range(lo_c, hi_c + 1):
                result = self.value(column, row)
                present = result.observed.presence is Presence.PRESENT
                if present and result.observed.value is not None:
                    values.append(result.observed.value)
                elif result.observed.presence in {Presence.ZERO, Presence.MISSING}:
                    values.append(Decimal("0"))
                elif self._is_formula(column, row):
                    # Excel skips text in ranges; an unresolved formula is not text.
                    raise FormulaError(f"unresolved-range-cell:{cell_coord(column, row)}")
        return values

    def _is_formula(self, column: int, row: int) -> bool:
        raw = self.formula_sheet.cell(row, column).value
        return isinstance(raw, str) and raw.startswith("=")


def _stored_number(raw: object) -> ObservedDecimal:
    if isinstance(raw, float):
        from math import isfinite

        if not isfinite(raw):
            return ObservedDecimal(presence=Presence.UNKNOWN, original="excel-nonfinite")
        return parse_observed(Decimal(str(raw)))
    if isinstance(raw, str) and raw.startswith("="):
        return ObservedDecimal(presence=Presence.UNKNOWN, original=raw)
    return parse_observed(raw)


class Parser:
    def __init__(self, text: str, sheet: SheetCalc) -> None:
        self.text = text.replace(" ", "")
        self.pos = 0
        self.sheet = sheet

    def parse(self) -> Decimal:
        value = self._cmp()
        if self.pos != len(self.text):
            raise FormulaError(f"trailing:{self.text[self.pos:]}")
        return value

    def _cmp(self) -> Decimal:
        value = self._expr()
        op = self._cmp_op()
        if not op:
            return value
        right = self._expr()
        if op == "=":
            return Decimal("1") if value == right else Decimal("0")
        if op == "<>":
            return Decimal("1") if value != right else Decimal("0")
        if op == ">":
            return Decimal("1") if value > right else Decimal("0")
        if op == "<":
            return Decimal("1") if value < right else Decimal("0")
        if op == ">=":
            return Decimal("1") if value >= right else Decimal("0")
        if op == "<=":
            return Decimal("1") if value <= right else Decimal("0")
        raise FormulaError(op)

    def _cmp_op(self) -> str:
        for token in ("<>", ">=", "<=", "=", ">", "<"):
            if self.text.startswith(token, self.pos):
                self.pos += len(token)
                return token
        return ""

    def _expr(self) -> Decimal:
        value = self._term()
        while self._peek() in ("+", "-"):
            op = self._get()
            right = self._term()
            value = value + right if op == "+" else value - right
        return value

    def _term(self) -> Decimal:
        value = self._factor()
        while self._peek() in ("*", "/"):
            op = self._get()
            right = self._factor()
            if op == "*":
                value = value * right
            else:
                if right == 0:
                    raise FormulaError("div-zero")
                value = value / right
        return value

    def _factor(self) -> Decimal:
        if self._peek() == "+":
            self._get()
            return self._factor()
        if self._peek() == "-":
            self._get()
            return -self._factor()
        if self._peek() == "(":
            self._get()
            value = self._expr()
            if self._get() != ")":
                raise FormulaError("unclosed")
            return value
        if self._peek().isalpha() or self._peek() == "$":
            return self._ident()
        return self._number()

    def _ident(self) -> Decimal:
        start = self.pos
        while self.pos < len(self.text) and (
            self.text[self.pos].isalnum() or self.text[self.pos] in "$_"
        ):
            self.pos += 1
        name = self.text[start : self.pos]
        if self._peek() == "(":
            self._get()
            if name.upper() in {"IFERROR", "IFNA"}:
                return self._iferror()
            args = self._args()
            if self._get() != ")":
                raise FormulaError("unclosed-fn")
            return _call(name.upper(), args)
        if self._peek() == ":":
            self._get()
            end = self.pos
            while self.pos < len(self.text) and (
                self.text[self.pos].isalnum() or self.text[self.pos] == "$"
            ):
                self.pos += 1
            token = name + ":" + self.text[end : self.pos]
            values = self.sheet.resolve_range(token)
            return sum(values, Decimal("0"))
        return self.sheet.resolve_ref(name)

    def _iferror(self) -> Decimal:
        start = self.pos
        depth = 1
        comma = None
        while self.pos < len(self.text) and depth:
            char = self.text[self.pos]
            if char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
                if depth == 0:
                    break
            elif char in {",", ";"} and depth == 1 and comma is None:
                comma = self.pos
            self.pos += 1
        if depth != 0:
            raise FormulaError("unclosed-iferror")
        end = self.pos
        self.pos += 1
        if comma is None:
            raise FormulaError("iferror-args")
        try:
            return Parser(self.text[start:comma], self.sheet).parse()
        except (FormulaError, InvalidOperation, ZeroDivisionError, RecursionError):
            return Parser(self.text[comma + 1 : end], self.sheet).parse()

    def _args(self) -> list[Decimal | list[Decimal]]:
        args: list[Decimal | list[Decimal]] = []
        if self._peek() == ")":
            return args
        while True:
            start = self.pos
            if self._looks_like_range():
                token = self._consume_range()
                args.append(self.sheet.resolve_range(token))
            else:
                args.append(self._cmp())
            if self._peek() == ",":
                self._get()
                continue
            if self._peek() == ";":
                self._get()
                continue
            break
            _ = start
        return args

    def _looks_like_range(self) -> bool:
        rest = self.text[self.pos :]
        match = re.match(
            r"^\$?[A-Za-z]{1,3}\$?\d{1,7}:\$?[A-Za-z]{1,3}\$?\d{1,7}", rest
        )
        return match is not None

    def _consume_range(self) -> str:
        match = re.match(
            r"^\$?[A-Za-z]{1,3}\$?\d{1,7}:\$?[A-Za-z]{1,3}\$?\d{1,7}",
            self.text[self.pos :],
        )
        if not match:
            raise FormulaError("range")
        token = match.group(0)
        self.pos += len(token)
        return token

    def _number(self) -> Decimal:
        start = self.pos
        while self.pos < len(self.text) and (
            self.text[self.pos].isdigit() or self.text[self.pos] in ".%"
        ):
            self.pos += 1
        token = self.text[start : self.pos]
        if not token:
            raise FormulaError("number")
        if token.endswith("%"):
            return Decimal(token[:-1]) / Decimal("100")
        return Decimal(token)

    def _peek(self) -> str:
        if self.pos >= len(self.text):
            return ""
        return self.text[self.pos]

    def _get(self) -> str:
        char = self._peek()
        self.pos += 1
        return char


def _call(name: str, args: list[Decimal | list[Decimal]]) -> Decimal:
    if name not in _FUNCS:
        raise FormulaError(f"fn:{name}")
    flat: list[Decimal] = []
    for arg in args:
        if isinstance(arg, list):
            flat.extend(arg)
        else:
            flat.append(arg)
    if name == "SUM":
        return sum(flat, Decimal("0"))
    if name == "ABS":
        if len(flat) != 1:
            raise FormulaError("abs-args")
        return abs(flat[0])
    if name == "MIN":
        return min(flat) if flat else Decimal("0")
    if name == "MAX":
        return max(flat) if flat else Decimal("0")
    if name in {"ROUNDUP", "ROUNDDOWN"}:
        if len(flat) == 1:
            value, digits = flat[0], 0
        elif len(flat) == 2:
            value, digits = flat[0], int(flat[1])
        else:
            raise FormulaError("round-args")
        quant = Decimal("1").scaleb(-digits)
        mode = ROUND_CEILING if name == "ROUNDUP" else ROUND_FLOOR
        if value < 0:
            mode = ROUND_FLOOR if name == "ROUNDUP" else ROUND_CEILING
        return value.quantize(quant, rounding=mode)
    if name == "ISERROR":
        return Decimal("0")
    if name == "ROUND":
        if len(flat) == 1:
            digits = 0
            value = flat[0]
        elif len(flat) == 2:
            value, digits_d = flat[0], flat[1]
            digits = int(digits_d)
        else:
            raise FormulaError("round-args")
        quant = Decimal("1").scaleb(-digits)
        return value.quantize(quant, rounding=ROUND_HALF_UP)
    if name == "IF":
        if len(args) != 3 or any(isinstance(arg, list) for arg in args):
            raise FormulaError("if-args")
        cond, yes, no = args  # type: ignore[misc]
        return yes if cond != 0 else no
    if name == "AVERAGE":
        return (sum(flat, Decimal("0")) / Decimal(len(flat))) if flat else Decimal("0")
    if name == "INT":
        if len(flat) != 1:
            raise FormulaError("int-args")
        return Decimal(int(flat[0]))
    if name in {"COUNT", "COUNTA", "N", "VALUE"}:
        if name in {"COUNT", "COUNTA"}:
            return Decimal(len(flat))
        return flat[0] if flat else Decimal("0")
    if name == "PRODUCT":
        value = Decimal("1")
        for item in flat:
            value *= item
        return value
    if name == "AND":
        return Decimal("1") if all(item != 0 for item in flat) else Decimal("0")
    if name == "OR":
        return Decimal("1") if any(item != 0 for item in flat) else Decimal("0")
    raise FormulaError(f"fn:{name}")
