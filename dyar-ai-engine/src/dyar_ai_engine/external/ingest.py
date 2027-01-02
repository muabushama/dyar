"""Normalize licensed external catalogs into a canonical table. No fake pairings."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from dyar_ai_engine.etl.taxonomy import classify_family, normalize_description, normalize_unit

FINISH_CATEGORIES = (
    "أعمال التشطيب",
    "الأرضيات",
    "الأسقف",
    "التركيبات الكهربائية",
    "أعمال التركيبات الكهربائية",
    "المياه والصرف الصحي - الأجهزة الداخلية",
    "أعمال الصرف الصحي الداخلية",
    "Finishing",
    "Floors",
    "Roofs",
    "Electrical",
)

WEAK_CATEGORY_FAMILY = {
    "أعمال التشطيب": "cladding",
    "الأرضيات": "ceramic_tile",
    "الأسقف": "gypsum_ceiling",
    "التركيبات الكهربائية": "electrical",
    "أعمال التركيبات الكهربائية": "electrical",
    "المياه والصرف الصحي - الأجهزة الداخلية": "sanitary",
    "أعمال الصرف الصحي الداخلية": "plumbing",
}


def ingest_external(*, external_root: Path, artifact_root: Path) -> dict[str, object]:
    cwicr = Path(external_root) / "cwicr"
    frames: list[pd.DataFrame] = []
    downloaded = []
    for path, locale, country, currency in (
        (cwicr / "DDC_CWICR_AR_DUBAI_Catalog.csv", "ar", "AE", "AED"),
        (cwicr / "DDC_CWICR_ENG_TORONTO_Catalog.csv", "en", "CA", "CAD"),
    ):
        if not path.is_file():
            continue
        downloaded.append(path.name)
        frames.append(_catalog_frame(path, locale=locale, country=country, currency=currency))
    if not frames:
        raise FileNotFoundError(f"no CWICR catalogs under {cwicr}")
    table = pd.concat(frames, ignore_index=True)
    finishing = table[table["finishing_scope"]].copy()
    out_dir = Path(artifact_root) / "external"
    out_dir.mkdir(parents=True, exist_ok=True)
    table_path = out_dir / "canonical_items.parquet"
    finishing_path = out_dir / "finishing_items.parquet"
    table.to_parquet(table_path, index=False)
    finishing.to_parquet(finishing_path, index=False)
    synonyms = _mine_synonyms(finishing)
    syn_path = out_dir / "extra_synonyms.json"
    syn_path.write_text(json.dumps(synonyms, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {
        "downloaded": downloaded,
        "canonical_items": int(len(table)),
        "finishing_items": int(len(finishing)),
        "independent_projects": 0,
        "geometry_samples": 0,
        "synonyms": len(synonyms),
        "prices_used_as_egyptian": False,
        "paths": {
            "canonical": str(table_path),
            "finishing": str(finishing_path),
            "synonyms": str(syn_path),
        },
    }


def _catalog_frame(path: Path, *, locale: str, country: str, currency: str) -> pd.DataFrame:
    raw = pd.read_csv(path)
    rows = []
    for index, row in raw.iterrows():
        name = row.get("name")
        if pd.isna(name) or not str(name).strip():
            continue
        category = str(row.get("category") or "")
        unit = normalize_unit(str(row.get("unit") or ""))
        family = classify_family(str(name))
        finishing = category in FINISH_CATEGORIES or family != "other"
        rows.append(
            {
                "source": "cwicr",
                "source_id": str(row.get("resource_code") or f"{path.stem}:{index}"),
                "country": country,
                "language": locale,
                "currency": currency,
                "price_date": None,
                "quantity_definition": "catalog_resource_not_project",
                "license": "Apache-2.0-structure; underlying-catalogue-terms-for-prices",
                "description": str(name),
                "description_normalized": normalize_description(str(name)),
                "unit": unit,
                "family": family,
                "category": category,
                "item_type": str(row.get("type") or ""),
                "finishing_scope": bool(finishing and str(row.get("type") or "") == "Material"),
                "foreign_price_present": bool(pd.notna(row.get("price_avg"))),
                "egyptian_rate": None,
            }
        )
    return pd.DataFrame(rows)


def _mine_synonyms(finishing: pd.DataFrame) -> list[dict[str, str]]:
    """Frequent phrases only. Weak category labels never override an existing match."""
    from collections import Counter

    counts: Counter[tuple[str, str]] = Counter()
    for _, row in finishing.iterrows():
        family = str(row["family"])
        if family == "other":
            family = WEAK_CATEGORY_FAMILY.get(str(row["category"]), "other")
        if family == "other":
            continue
        text = str(row["description_normalized"])
        for token in _candidate_phrases(text):
            if classify_family(token) == "other" and 4 <= len(token) <= 28:
                counts[(token, family)] += 1
    kept = [(phrase, family, n) for (phrase, family), n in counts.items() if n >= 4]
    kept.sort(key=lambda item: (-item[2], item[0]))
    return [
        {"phrase": phrase, "family": family, "origin": "cwicr-catalog", "n": str(n)}
        for phrase, family, n in kept[:80]
    ]


_STOP = {
    "من",
    "في",
    "مع",
    "على",
    "الى",
    "إلى",
    "the",
    "of",
    "and",
    "for",
    "mm",
    "مم",
    "سماكة",
    "ابعاد",
    "أبعاد",
}


def _candidate_phrases(text: str) -> list[str]:
    words = [
        part
        for part in text.replace("،", " ").replace(",", " ").split()
        if part and part not in _STOP and not any(ch.isdigit() for ch in part)
    ]
    phrases = []
    for n in (2, 3):
        for i in range(len(words) - n + 1):
            phrases.append(" ".join(words[i : i + n]))
    return phrases
