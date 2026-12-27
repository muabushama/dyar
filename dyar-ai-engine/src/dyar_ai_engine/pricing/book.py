"""Private SQLite price book. File stays under DYAR_ARTIFACT_ROOT, never git."""

from __future__ import annotations

import sqlite3
from datetime import UTC, date, datetime
from pathlib import Path

from dyar_ai_engine.money import parse_money
from dyar_ai_engine.pricing.errors import HoldoutPriceError, PricingError
from dyar_ai_engine.pricing.types import AuditEvent, PriceEntry

SCHEMA = """
CREATE TABLE IF NOT EXISTS permitted_projects (
    anon_id TEXT PRIMARY KEY,
    split TEXT NOT NULL,
    permitted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS price_entries (
    entry_id TEXT PRIMARY KEY,
    item_code TEXT NOT NULL,
    spec TEXT NOT NULL,
    brand TEXT,
    unit TEXT NOT NULL,
    material_cost TEXT,
    labor_cost TEXT,
    selling_rate TEXT,
    contractual_rate TEXT,
    supplier TEXT,
    effective_date TEXT NOT NULL,
    currency TEXT NOT NULL,
    source TEXT NOT NULL,
    approval_status TEXT NOT NULL,
    project_anon_id TEXT,
    split TEXT,
    equivalent_spec TEXT,
    stale_after_days INTEGER,
    created_at TEXT NOT NULL,
    marker TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS price_audit (
    audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    source_uri TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    recorded_at TEXT NOT NULL
);
"""


class PriceBook:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self._conn = sqlite3.connect(str(path))
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.executescript(SCHEMA)
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    def permit_project(self, anon_id: str, *, split: str, permitted: bool) -> None:
        self._conn.execute(
            """
            INSERT INTO permitted_projects (anon_id, split, permitted)
            VALUES (?, ?, ?)
            ON CONFLICT(anon_id) DO UPDATE SET
                split = excluded.split, permitted = excluded.permitted
            """,
            (anon_id, split, 1 if permitted else 0),
        )
        self._conn.commit()

    def is_permitted(self, anon_id: str) -> bool:
        row = self._conn.execute(
            "SELECT permitted, split FROM permitted_projects WHERE anon_id = ?",
            (anon_id,),
        ).fetchone()
        if row is None:
            return False
        if str(row["split"]) == "holdout":
            return False
        return bool(row["permitted"])

    def insert(
        self, entry: PriceEntry, *, actor: str, source_uri: str, action: str = "insert"
    ) -> None:
        if entry.project_anon_id and not self.is_permitted(entry.project_anon_id):
            raise HoldoutPriceError(
                "refusing price extract from non-permitted or holdout project "
                f"{entry.project_anon_id}"
            )
        if entry.approval_status not in {"draft", "approved", "superseded"}:
            raise PricingError(f"invalid approval_status {entry.approval_status}")
        payload = _row(entry)
        self._conn.execute(
            """
            INSERT INTO price_entries (
                entry_id, item_code, spec, brand, unit,
                material_cost, labor_cost, selling_rate, contractual_rate,
                supplier, effective_date, currency, source, approval_status,
                project_anon_id, split, equivalent_spec, stale_after_days,
                created_at, marker
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            payload,
        )
        self._audit(entry.entry_id, action, actor, source_uri, before=None, after=entry)
        self._conn.commit()

    def supersede(self, entry_id: str, *, actor: str, source_uri: str) -> None:
        current = self.get(entry_id)
        if current is None:
            raise PricingError(f"missing entry {entry_id}")
        self._conn.execute(
            "UPDATE price_entries SET approval_status = 'superseded' WHERE entry_id = ?",
            (entry_id,),
        )
        updated = current.model_copy(update={"approval_status": "superseded"})
        self._audit(entry_id, "supersede", actor, source_uri, before=current, after=updated)
        self._conn.commit()

    def get(self, entry_id: str) -> PriceEntry | None:
        row = self._conn.execute(
            "SELECT * FROM price_entries WHERE entry_id = ?", (entry_id,)
        ).fetchone()
        return None if row is None else _from_row(row)

    def fetch_approved(
        self,
        *,
        item_code: str | None,
        spec: str | None,
        equivalent_spec: str | None,
        unit: str,
        as_of: date,
        require_catalog: bool,
    ) -> list[PriceEntry]:
        clauses = [
            "approval_status = 'approved'",
            "unit = ?",
            "effective_date <= ?",
        ]
        params: list[object] = [unit, as_of.isoformat()]
        if require_catalog:
            clauses.append("project_anon_id IS NULL")
        if item_code is not None:
            clauses.append("item_code = ?")
            params.append(item_code)
        if spec is not None:
            clauses.append("spec = ?")
            params.append(spec)
        if equivalent_spec is not None:
            clauses.append("equivalent_spec = ?")
            params.append(equivalent_spec)
        sql = (
            "SELECT * FROM price_entries WHERE "
            + " AND ".join(clauses)
            + " ORDER BY effective_date DESC, entry_id DESC"
        )
        rows = self._conn.execute(sql, params).fetchall()
        return [_from_row(row) for row in rows]

    def fetch_historical(
        self, *, item_code: str, spec: str, unit: str, as_of: date
    ) -> list[PriceEntry]:
        rows = self._conn.execute(
            """
            SELECT e.* FROM price_entries e
            JOIN permitted_projects p ON p.anon_id = e.project_anon_id
            WHERE e.approval_status = 'approved'
              AND e.unit = ?
              AND e.effective_date <= ?
              AND e.project_anon_id IS NOT NULL
              AND p.permitted = 1
              AND p.split != 'holdout'
              AND (e.item_code = ? OR e.spec = ?)
            ORDER BY e.effective_date DESC, e.entry_id DESC
            """,
            (unit, as_of.isoformat(), item_code, spec),
        ).fetchall()
        return [_from_row(row) for row in rows]

    def audit_log(self, entry_id: str | None = None) -> list[AuditEvent]:
        if entry_id is None:
            rows = self._conn.execute(
                "SELECT audit_id, entry_id, action, actor, source_uri, recorded_at "
                "FROM price_audit ORDER BY audit_id"
            ).fetchall()
        else:
            rows = self._conn.execute(
                "SELECT audit_id, entry_id, action, actor, source_uri, recorded_at "
                "FROM price_audit WHERE entry_id = ? ORDER BY audit_id",
                (entry_id,),
            ).fetchall()
        return [
            AuditEvent(
                audit_id=int(row["audit_id"]),
                entry_id=str(row["entry_id"]),
                action=str(row["action"]),
                actor=str(row["actor"]),
                source_uri=str(row["source_uri"]),
                recorded_at=str(row["recorded_at"]),
            )
            for row in rows
        ]

    def _audit(
        self,
        entry_id: str,
        action: str,
        actor: str,
        source_uri: str,
        *,
        before: PriceEntry | None,
        after: PriceEntry | None,
    ) -> None:
        self._conn.execute(
            """
            INSERT INTO price_audit (
                entry_id, action, actor, source_uri, before_json, after_json, recorded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                entry_id,
                action,
                actor,
                source_uri,
                None if before is None else before.model_dump_json(),
                None if after is None else after.model_dump_json(),
                datetime.now(tz=UTC).isoformat(),
            ),
        )


def _money_text(value: object) -> str | None:
    if value is None:
        return None
    return format(parse_money(value), "f")


def _row(entry: PriceEntry) -> tuple[object, ...]:
    return (
        entry.entry_id,
        entry.item_code,
        entry.spec,
        entry.brand,
        entry.unit,
        _money_text(entry.material_cost),
        _money_text(entry.labor_cost),
        _money_text(entry.selling_rate),
        _money_text(entry.contractual_rate),
        entry.supplier,
        entry.effective_date.isoformat(),
        entry.currency,
        entry.source,
        entry.approval_status,
        entry.project_anon_id,
        entry.split,
        entry.equivalent_spec,
        entry.stale_after_days,
        datetime.now(tz=UTC).isoformat(),
        entry.marker,
    )


def _from_row(row: sqlite3.Row) -> PriceEntry:
    return PriceEntry(
        entry_id=str(row["entry_id"]),
        item_code=str(row["item_code"]),
        spec=str(row["spec"]),
        brand=row["brand"],
        unit=str(row["unit"]),
        material_cost=_parse(row["material_cost"]),
        labor_cost=_parse(row["labor_cost"]),
        selling_rate=_parse(row["selling_rate"]),
        contractual_rate=_parse(row["contractual_rate"]),
        supplier=row["supplier"],
        effective_date=date.fromisoformat(str(row["effective_date"])),
        currency=str(row["currency"]),
        source=str(row["source"]),
        approval_status=str(row["approval_status"]),  # type: ignore[arg-type]
        project_anon_id=row["project_anon_id"],
        split=row["split"],
        equivalent_spec=row["equivalent_spec"],
        stale_after_days=row["stale_after_days"],
        marker=str(row["marker"]),
    )


def _parse(value: object) -> object:
    if value is None:
        return None
    return parse_money(str(value))
