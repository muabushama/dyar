"""Verified external dataset registry. Licenses are not assumed."""

from __future__ import annotations

from typing import Any

REGISTRY: list[dict[str, Any]] = [
    {
        "id": "swiss-dwellings",
        "title": "Swiss Dwellings",
        "url": "https://zenodo.org/records/7215005",
        "publisher": "Zenodo / Swiss Dwellings authors",
        "license": "CC BY 4.0 (typical Zenodo record; not verified this run)",
        "commercial_use": "unknown-unverified",
        "download": "blocked",
        "reason": "Zenodo returned HTTP 403 unusual-traffic for this network. No bypass.",
        "tasks": ["geometry", "room_area"],
        "independent_projects": None,
        "size": "large geodata; do not auto-download image archives",
        "relevance": "European apartment geometry; useful for takeoff rules, not Egyptian rates",
    },
    {
        "id": "cwicr",
        "title": "CWICR Construction Rates",
        "url": "https://huggingface.co/datasets/DataDrivenConstruction/cwicr-construction-rates",
        "publisher": "DataDrivenConstruction / Artem Boiko",
        "version": "HF dataset snapshot downloaded 2026-12-28",
        "license": (
            "Apache-2.0 for dataset structure and derived metadata; "
            "underlying national catalogues keep their own terms for raw prices"
        ),
        "commercial_use": (
            "structure/metadata yes; raw foreign prices not used as Egyptian selling rates"
        ),
        "download": "catalogs-only",
        "files": [
            "AR/DDC_CWICR_AR_DUBAI_Catalog.csv (3.2 MiB, 6671 rows)",
            "EN/DDC_CWICR_ENG_TORONTO_Catalog.csv (2.1 MiB, 7184 rows)",
        ],
        "currency": "AED / CAD in catalogs — stored as foreign, never converted to EGP",
        "tasks": ["taxonomy", "units", "semantic_retrieval"],
        "independent_projects": 0,
        "note": "Rate rows are catalog items, not construction projects",
        "relevance": (
            "Arabic finishing vocabulary (Dubai locale). Egypt mentioned as international "
            "project locale in README, not an Egyptian price book."
        ),
    },
    {
        "id": "turkey-residential-boq",
        "title": "Residential Building BOQ — Turkey",
        "url": "https://zenodo.org/records/17952418",
        "publisher": "Zenodo (record 17952418)",
        "license": "unverified",
        "commercial_use": "unknown-unverified",
        "download": "blocked",
        "reason": "Zenodo HTTP 403. Commercial permission not established.",
        "tasks": ["boq_parsing"],
    },
    {
        "id": "hypersim",
        "title": "Apple Hypersim",
        "url": "https://github.com/apple/ml-hypersim",
        "publisher": "Apple AIML",
        "license": (
            "not verified this run (LICENSE 404 on /main); historically research/non-commercial"
        ),
        "commercial_use": "excluded",
        "download": "skipped",
        "reason": "Commercial-use permission not established. Archive is enormous. No GPU.",
        "tasks": ["render_understanding"],
    },
    {
        "id": "cubicasa5k",
        "title": "CubiCasa5K",
        "url": "https://github.com/CubiCasa/CubiCasa5k",
        "publisher": "CubiCasa",
        "license": "CC BY-NC 4.0",
        "commercial_use": "no",
        "download": "excluded",
        "reason": (
            "Non-commercial license. DYAR commercial estimation cannot train on it "
            "without permission."
        ),
        "tasks": ["floorplan_geometry"],
    },
    {
        "id": "nigeria-finishes",
        "title": "Residential Building Finishes — Nigeria",
        "url": "https://zenodo.org/records/21310227",
        "publisher": "Zenodo (record 21310227)",
        "license": "unverified",
        "commercial_use": "unknown-unverified",
        "download": "blocked",
        "reason": "Zenodo HTTP 403. Commercial permission not established.",
        "tasks": ["cost_research"],
    },
    {
        "id": "mhuc-egypt-materials",
        "title": "Egyptian MHUC building-material bulletins",
        "url": "https://mhucdemo.idsc.gov.eg/building-materials",
        "publisher": "Ministry of Housing, Utilities and Urban Communities (Egypt)",
        "license": "government publication; all rights reserved notice on site",
        "commercial_use": "reference-listing-only",
        "download": "html-index-only",
        "reason": (
            "Page lists bulletin dates (2020–2026) without machine-readable rate tables. "
            "No PDF rates ingested."
        ),
        "tasks": ["local_price_reference"],
        "price_date": "bulletins named through Dec 2026; values not extracted",
    },
    {
        "id": "capmas-building-materials",
        "title": "CAPMAS prices of building materials",
        "url": "https://censusinfo.capmas.gov.eg/Metadata-en-v4.2/index.php/catalog/Prices-of-building-materials/about",
        "publisher": "CAPMAS Egypt",
        "license": "official statistics; redistribution terms not captured this run",
        "commercial_use": "unknown-unverified",
        "download": "not-ingested",
        "reason": (
            "Metadata catalog page; no verified bulk extract. Do not invent current EGP rates."
        ),
        "tasks": ["local_price_reference"],
    },
]


def registry_rows() -> list[dict[str, Any]]:
    return REGISTRY
