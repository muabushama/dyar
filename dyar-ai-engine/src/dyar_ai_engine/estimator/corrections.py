"""Append-only correction history. Training use needs a separate explicit approval."""

from __future__ import annotations

import hashlib
import json
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

from dyar_ai_engine.estimator.calc import recalculate, round_money, round_quantity
from dyar_ai_engine.estimator.storage import now_utc, run_lock, write_private
from dyar_ai_engine.estimator.types import Estimate, EstimateLine, EstimatorError

HISTORY = "corrections.jsonl"
APPROVAL = "training-approval.json"
EDITABLE = {
    "description",
    "unit",
    "quantity",
    "material_cost",
    "labor_cost",
    "unit_rate",
    "inclusion",
    "reviewed",
}
Action = Literal["correct", "undo", "add", "exclude", "approve_training", "revoke_training"]


class Correction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seq: int
    at: str
    action: Action
    line_id: str | None = None
    field: str | None = None
    old: Any = None
    new: Any = None
    reason: str
    prev_hash: str
    hash: str = ""


class TrainingApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approved: bool = False
    at: str | None = None
    reason: str = ""
    history_hash: str = ""


def load_history(directory: Path) -> list[Correction]:
    path = directory / HISTORY
    if not path.is_file():
        return []
    events: list[Correction] = []
    previous = "0" * 64
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        event = Correction.model_validate_json(line)
        if event.prev_hash != previous or event.hash != _digest(event):
            raise EstimatorError("سجل التصحيحات تالف ولا يمكن الاعتماد عليه.")
        events.append(event)
        previous = event.hash
    return events


def load_approval(directory: Path) -> TrainingApproval:
    path = directory / APPROVAL
    if not path.is_file():
        return TrainingApproval()
    return TrainingApproval.model_validate_json(path.read_text(encoding="utf-8"))


def apply_history(base: Estimate, directory: Path) -> Estimate:
    lines = [line.model_copy(deep=True) for line in base.lines]
    revision = 0
    for event in load_history(directory):
        if event.action in {"approve_training", "revoke_training"}:
            continue
        lines = _apply(lines, event)
        revision += 1
    updated, totals = recalculate(lines)
    return base.model_copy(update={"lines": updated, "totals": totals, "revision": revision})


def record(
    directory: Path,
    base: Estimate,
    *,
    action: Action,
    reason: str,
    line_id: str | None = None,
    field: str | None = None,
    new: Any = None,
) -> Estimate:
    note = (reason or "").strip()
    if not note:
        raise EstimatorError("اكتب سبب التصحيح قبل الحفظ.")
    with run_lock(directory):
        current = apply_history(base, directory)
        history = load_history(directory)
        previous = history[-1].hash if history else "0" * 64
        old = None
        if action == "correct":
            line = _line(current.lines, line_id)
            if field not in EDITABLE:
                raise EstimatorError("هذا الحقل لا يمكن تصحيحه.")
            old = _plain(getattr(line, field))
            new = _coerce(field, new)
        elif action == "undo":
            target = _last_undoable(history)
            if target is None:
                raise EstimatorError("لا يوجد تصحيح يمكن التراجع عنه.")
            old = target.seq
            new = target.model_dump(mode="json")
            line_id = target.line_id
            field = target.field
        elif action == "add":
            new = _new_line(current, new)
            line_id = new["line_id"]
        elif action == "exclude":
            line = _line(current.lines, line_id)
            old = line.inclusion
            new = "excluded"
            field = "inclusion"
            action = "correct"
        elif action in {"approve_training", "revoke_training"}:
            old = load_approval(directory).approved
            new = action == "approve_training"
        event = Correction(
            seq=len(history) + 1,
            at=now_utc(),
            action=action,
            line_id=line_id,
            field=field,
            old=old,
            new=new,
            reason=note,
            prev_hash=previous,
        )
        event = event.model_copy(update={"hash": _digest(event)})
        _append(directory / HISTORY, event)
        if action in {"approve_training", "revoke_training"}:
            approval = TrainingApproval(
                approved=bool(new),
                at=event.at,
                reason=note,
                history_hash=event.hash,
            )
            write_private(
                directory / APPROVAL,
                (approval.model_dump_json(indent=2) + "\n").encode("utf-8"),
            )
        return apply_history(base, directory)


def approved_training_rows(directory: Path, estimate: Estimate) -> list[dict[str, Any]]:
    approval = load_approval(directory)
    if not approval.approved:
        raise EstimatorError("التصحيحات غير معتمدة للتدريب. الاعتماد قرار صريح ومنفصل.")
    rows = []
    for line in estimate.lines:
        if not line.corrected_fields and not line.added_by_user:
            continue
        rows.append(
            {
                "run_id": estimate.run_id,
                "line_id": line.line_id,
                "item_code": line.item_code,
                "description": line.description,
                "unit": line.unit,
                "quantity": None if line.quantity is None else format(line.quantity, "f"),
                "unit_rate": None if line.unit_rate is None else format(line.unit_rate, "f"),
                "inclusion": line.inclusion,
                "corrected_fields": list(line.corrected_fields),
            }
        )
    return rows


def _apply(lines: list[EstimateLine], event: Correction) -> list[EstimateLine]:
    if event.action == "undo":
        original = Correction.model_validate(event.new)
        return _undo(lines, original)
    if event.action == "add":
        added = EstimateLine.model_validate(event.new)
        return [*lines, added]
    line = _line(lines, event.line_id)
    field = str(event.field)
    value = _coerce(field, event.new)
    updated = line.model_copy(
        update={
            field: value,
            "corrected_fields": list(dict.fromkeys([*line.corrected_fields, field])),
            "reviewed": True if field == "reviewed" else line.reviewed or field != "reviewed",
        }
    )
    if field == "quantity":
        updated = updated.model_copy(update={"quantity_method": "manual"})
    if field == "unit_rate":
        updated = updated.model_copy(update={"rate_source": "manual"})
    return [updated if item.line_id == line.line_id else item for item in lines]


def _undo(lines: list[EstimateLine], original: Correction) -> list[EstimateLine]:
    if original.action == "add":
        return [line for line in lines if line.line_id != original.line_id]
    line = _line(lines, original.line_id)
    field = str(original.field)
    restored = line.model_copy(update={field: _coerce(field, original.old)})
    remaining = [name for name in line.corrected_fields if name != field]
    restored = restored.model_copy(update={"corrected_fields": remaining})
    return [restored if item.line_id == line.line_id else item for item in lines]


def _new_line(estimate: Estimate, payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise EstimatorError("بيانات البند الجديد غير مكتملة.")
    description = str(payload.get("description") or "").strip()
    unit = str(payload.get("unit") or "").strip()
    if not description or not unit:
        raise EstimatorError("البند الجديد يحتاج بياناً ووحدة.")
    line_id = f"manual-{len(estimate.lines) + 1:03d}"
    line = EstimateLine(
        line_id=line_id,
        item_code=str(payload.get("item_code") or line_id),
        description=description,
        category=str(payload.get("category") or "other"),
        unit=unit,
        quantity=_coerce("quantity", payload.get("quantity")),
        material_cost=_coerce("material_cost", payload.get("material_cost")),
        labor_cost=_coerce("labor_cost", payload.get("labor_cost")),
        unit_rate=_coerce("unit_rate", payload.get("unit_rate")),
        quantity_method="manual",
        rate_source="manual" if payload.get("unit_rate") not in (None, "") else "unknown",
        inclusion=payload.get("inclusion") or "confirm",
        added_by_user=True,
        evidence=["أضيف يدوياً أثناء المراجعة"],
        reviewed=True,
    )
    return json.loads(line.model_dump_json())


def _last_undoable(history: list[Correction]) -> Correction | None:
    undone = {event.old for event in history if event.action == "undo"}
    for event in reversed(history):
        if event.action in {"correct", "add", "exclude"} and event.seq not in undone:
            return event
    return None


def _line(lines: list[EstimateLine], line_id: str | None) -> EstimateLine:
    for line in lines:
        if line.line_id == line_id:
            return line
    raise EstimatorError("البند المطلوب غير موجود في هذا التقدير.")


def _coerce(field: str | None, value: Any) -> Any:
    if field in {"quantity", "material_cost", "labor_cost", "unit_rate"}:
        if value in (None, ""):
            return None
        amount = value if isinstance(value, Decimal) else Decimal(str(value))
        return round_quantity(amount) if field == "quantity" else round_money(amount)
    if field == "reviewed":
        return bool(value)
    if field == "inclusion":
        if value not in {"required", "optional", "confirm", "unsupported", "excluded"}:
            raise EstimatorError("حالة البند غير معروفة.")
        return value
    if field in {"description", "unit"}:
        text = str(value or "").strip()
        if not text:
            raise EstimatorError("لا يمكن ترك هذا الحقل فارغاً.")
        return text
    return value


def _plain(value: Any) -> Any:
    if isinstance(value, Decimal):
        return format(value, "f")
    return value


def _digest(event: Correction) -> str:
    payload = event.model_dump(mode="json")
    payload["hash"] = ""
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _append(path: Path, event: Correction) -> None:
    previous = path.read_bytes() if path.is_file() else b""
    write_private(path, previous + (event.model_dump_json() + "\n").encode("utf-8"))
