"""Egyptian EGP price acquisition. Foreign rates are never converted."""

from __future__ import annotations

import hashlib
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import pandas as pd

from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.external.records import write_json
from dyar_ai_engine.money import parse_money
from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.extract import extract_historical_rate
from dyar_ai_engine.pricing.types import PriceEntry

BOOK_VERSION = "egypt-v1"
CAPMAS_FAMILIES = {
    "4225": ("gypsum_ceiling", "ton", "gypsum per ton"),
    "4246": ("ceramic_tile", "m2", "ceramic per square meter"),
    "4283": ("ceramic_tile", "m2", "tiles per square meter"),
    "4293": ("marble", "m2", "marble per square meter"),
    "4299": ("marble", "m2", "granite per square meter"),
    "4256": ("window", "m2", "glass per square meter"),
    "4229": ("plumbing", "lm", "pipes per meter"),
    "4255": ("masonry", "m3", "sand and gravel per cubic meter"),
    "4249": ("masonry", "m3", "gravel per cubic meter"),
    "4237": ("masonry", "thousand", "cement bricks per thousand"),
    "4271": ("masonry", "bag50kg", "cement 50 kg"),
    "4274": ("masonry", "ton", "steel per ton"),
    "4265": ("parquet", "m3", "timber per cubic meter"),
}

FINISHING_FAMILIES = (
    "ceramic_tile",
    "porcelain_tile",
    "marble",
    "parquet",
    "gypsum_ceiling",
    "gypsum_board",
    "paint",
    "paint_plastic",
    "paint_oil",
    "plaster",
    "skirting",
    "waterproofing",
    "wallpaper",
    "sanitary",
    "kitchen",
    "door",
    "window",
    "electrical",
    "lighting",
    "plumbing",
    "cladding",
)

HOLDOUT_PREFIX = "holdout"


def _money(value: object) -> Decimal | None:
    if value in (None, "") or (isinstance(value, float) and value != value):
        return None
    try:
        parsed = parse_money(str(value))
    except Exception:
        try:
            parsed = Decimal(str(value))
        except (InvalidOperation, ValueError):
            return None
    if not parsed.is_finite() or parsed < 0:
        return None
    return parsed


def _entry_id(*parts: str) -> str:
    digest = hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:16]
    return f"egp-{digest}"


def ingest_capmas_parquet(
    path: Path, book: PriceBook, *, actor: str, source_uri: str
) -> dict[str, Any]:
    frame = pd.read_parquet(path)
    inserted = 0
    skipped = 0
    families: dict[str, int] = {}
    for row in frame.itertuples(index=False):
        indicator = str(getattr(row, "indicator_id", "") or "")
        mapping = CAPMAS_FAMILIES.get(indicator)
        if mapping is None:
            skipped += 1
            continue
        family, unit, spec = mapping
        amount = _money(getattr(row, "value", None))
        if amount is None:
            skipped += 1
            continue
        year = int(row.year)
        month = int(row.month or 1)
        effective = date(year, month, 1)
        item_code = f"CAPMAS-{indicator}-{family}"
        entry = PriceEntry(
            entry_id=_entry_id(
                item_code, effective.isoformat(), spec, str(getattr(row, "filter_id", ""))
            ),
            item_code=item_code,
            spec=spec,
            unit=unit,
            material_cost=amount,
            labor_cost=None,
            selling_rate=None,
            contractual_rate=None,
            effective_date=effective,
            currency="EGP",
            source=source_uri,
            approval_status="approved",
            project_anon_id=None,
            split=None,
            equivalent_spec=family,
            stale_after_days=400,
            marker="CAPMAS_RETAIL",
        )
        try:
            book.insert(entry, actor=actor, source_uri=source_uri)
            inserted += 1
            families[family] = families.get(family, 0) + 1
        except Exception:
            skipped += 1
    return {
        "source": "capmas",
        "rows_read": int(len(frame)),
        "inserted": inserted,
        "skipped": skipped,
        "families": families,
        "currency": "EGP",
        "used_as": "material_cost",
        "selling_copied": False,
        "fx_conversion": False,
    }


def ingest_dyar_history(
    parquet: Path,
    book: PriceBook,
    *,
    holdout_id: str,
    actor: str,
    source_uri: str,
) -> dict[str, Any]:
    frame = pd.read_parquet(parquet)
    inserted = 0
    skipped = 0
    families: dict[str, int] = {}
    permitted: set[str] = set()
    records = frame.to_dict(orient="records")
    for row in records:
        anon = str(row.get("anon_id") or "")
        split = str(row.get("split") or "development")
        if anon == holdout_id or split == HOLDOUT_PREFIX:
            skipped += 1
            continue
        currency = str(row.get("currency") or "EGP").upper().replace(".", "")
        if currency not in {"EGP", "LE", "جنيه"}:
            skipped += 1
            continue
        amount = _money(row.get("amount.value"))
        if amount is None:
            skipped += 1
            continue
        catalog = str(row.get("catalog_key") or "")
        parts = catalog.split("|")
        family = parts[0] if parts else "other"
        unit = normalize_unit(parts[2] if len(parts) >= 3 else "unknown")
        if anon not in permitted:
            book.permit_project(anon, split="development", permitted=True)
            permitted.add(anon)
        entry = PriceEntry(
            entry_id=_entry_id("dyar", anon, catalog, str(row.get("price_id") or "")),
            item_code=catalog or f"DYAR-{family}",
            spec=family,
            unit=unit,
            material_cost=None,
            labor_cost=None,
            selling_rate=None,
            contractual_rate=amount,
            effective_date=date(2020, 1, 1),
            currency="EGP",
            source=source_uri,
            approval_status="approved",
            project_anon_id=anon,
            split="development",
            equivalent_spec=family if family != "other" else None,
            stale_after_days=None,
            marker="DYAR_HISTORICAL",
        )
        try:
            extract_historical_rate(book, entry, actor=actor, source_uri=source_uri)
            inserted += 1
            families[family] = families.get(family, 0) + 1
        except Exception:
            skipped += 1
    return {
        "source": "dyar-development-history",
        "rows_read": int(len(frame)),
        "inserted": inserted,
        "skipped": skipped,
        "families": families,
        "projects": len(permitted),
        "holdout_used": False,
        "undated": True,
        "used_as": "historical_comparable",
        "current_market": False,
        "fx_conversion": False,
    }


def coverage(book: PriceBook) -> dict[str, Any]:
    rows = book._conn.execute(
        """
        SELECT equivalent_spec, marker, COUNT(*) AS n
        FROM price_entries
        WHERE approval_status = 'approved' AND currency = 'EGP'
        GROUP BY equivalent_spec, marker
        """
    ).fetchall()
    by_family: dict[str, dict[str, int]] = {}
    total = 0
    for row in rows:
        family = str(row["equivalent_spec"] or "unmapped")
        marker = str(row["marker"])
        count = int(row["n"])
        by_family.setdefault(family, {})[marker] = count
        total += count
    present = {
        name
        for name, counts in by_family.items()
        if sum(counts.values()) > 0 and name != "unmapped"
    }
    missing = [name for name in FINISHING_FAMILIES if name not in present]
    return {
        "version": BOOK_VERSION,
        "egp_rows": total,
        "by_family": by_family,
        "missing_finishing_families": missing,
        "foreign_rates_converted_to_egp": False,
    }


def build_egyptian_book(
    *,
    book_path: Path,
    capmas_parquet: Path | None,
    dyar_history: Path | None,
    holdout_id: str,
    manifest_path: Path,
) -> dict[str, Any]:
    book = PriceBook(book_path)
    book.permit_project(holdout_id, split="holdout", permitted=False)
    reports: list[dict[str, Any]] = []
    if capmas_parquet is not None and capmas_parquet.is_file():
        reports.append(
            ingest_capmas_parquet(
                capmas_parquet,
                book,
                actor="egypt-acquire",
                source_uri="capmas://publication/72",
            )
        )
    if dyar_history is not None and dyar_history.is_file():
        reports.append(
            ingest_dyar_history(
                dyar_history,
                book,
                holdout_id=holdout_id,
                actor="egypt-acquire",
                source_uri="dyar://etl/v3/price_history",
            )
        )
    summary = {
        "version": BOOK_VERSION,
        "book": str(book_path),
        "sources": reports,
        "coverage": coverage(book),
        "invented_market": False,
        "holdout_prices_used": False,
        "banner": "مستخلص متوقع — غير معتمد للصرف",
    }
    write_json(summary, manifest_path)
    book.close()
    return summary
