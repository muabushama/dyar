"""Verified external dataset registry. Licenses are not assumed."""

from __future__ import annotations

from typing import Any

REGISTRY: list[dict[str, Any]] = [
    {
        "id": "resplan",
        "title": "ResPlan residential floor plans",
        "url": "https://github.com/m-agour/ResPlan",
        "publisher": "Abouagour and Garyfallidis",
        "license": "CC BY 4.0 data (GitHub LICENSE); code MIT",
        "commercial_use": "yes-with-attribution",
        "download": "github-zip",
        "reason": (
            "Kaggle listing also shows CC BY-NC-SA; GitHub author LICENSE is CC BY 4.0 "
            "and is the grant used."
        ),
        "tasks": ["geometry", "room_area"],
        "independent_projects": 0,
        "independent_plans": 17000,
        "relevance": (
            "Residential vector geometry. Not Egyptian prices. Pickle converted in isolation."
        ),
    },
    {
        "id": "gni-bim",
        "title": "GNI BIM Dataset",
        "url": "https://zenodo.org/records/19722012",
        "publisher": "TUM Georg Nemetschek Institute",
        "license": "CC BY 4.0",
        "commercial_use": "yes-with-attribution",
        "download": "zenodo",
        "tasks": ["ifc_quantities"],
        "independent_projects": 0,
        "independent_ifc_files": 224,
        "relevance": "Student IFC geometry. Not DYAR finishing projects.",
    },
    {
        "id": "large-scale-ifc",
        "title": "A Large-Scale 3D IFC Dataset",
        "url": "https://zenodo.org/records/23319644",
        "publisher": "Hosseynzadeh et al.",
        "license": "CC BY 4.0",
        "commercial_use": "embargoed-until-2027-02-15",
        "download": "embargoed",
        "reason": (
            "Predecessor 20788323 was deleted for personal-data. "
            "Current files empty until embargo."
        ),
        "tasks": ["ifc_quantities"],
        "independent_projects": 0,
    },
    {
        "id": "mlstruct-fp",
        "title": "MLSTRUCT-FP",
        "url": "https://github.com/MLSTRUCT/MLStructFP",
        "publisher": "MLSTRUCT",
        "license": "library MIT; dataset unverified",
        "commercial_use": "not-established",
        "download": "blocked-form-gated",
        "reason": "Dataset archive requires a Google Form. Library MIT is not a dataset grant.",
        "tasks": ["floorplan-images"],
        "independent_projects": 0,
    },
    {
        "id": "capmas-egypt-retail",
        "title": "CAPMAS average retail prices of building materials",
        "url": "https://www.capmas.gov.eg",
        "publisher": "CAPMAS Egypt",
        "license": "official statistics; HF packaging license:other",
        "commercial_use": "material-cost-reference",
        "download": "hf-parquet-of-publication-72",
        "currency": "EGP",
        "tasks": ["egyptian_prices"],
        "independent_projects": 0,
        "relevance": "Dated EGP retail material prices. Never selling rates. Never FX conversion.",
    },
    {
        "id": "swiss-dwellings",
        "title": "Swiss Dwellings",
        "url": "https://zenodo.org/records/7788422",
        "publisher": "Archilyse AG via Zenodo",
        "license": "CC BY 4.0",
        "commercial_use": "yes-with-attribution",
        "download": "reused-private-bundle",
        "tasks": ["geometry", "room_area"],
        "independent_projects": 0,
        "independent_buildings": 3184,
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
        "license": "CC BY 4.0",
        "commercial_use": "yes-with-attribution",
        "download": "reused-private-bundle",
        "independent_projects": 1,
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
        "license": "CC BY 4.0",
        "commercial_use": "foreign-ngn-not-converted",
        "download": "reused-private-bundle",
        "currency": "NGN",
        "independent_projects": 0,
        "note": "Aggregate project costs in Naira. Never converted to EGP.",
        "tasks": ["cost_research"],
    },
    {
        "id": "mhuc-egypt-materials",
        "title": "Egyptian MHUC building-material bulletins",
        "url": "https://mhucdemo.idsc.gov.eg/building-materials",
        "publisher": "Ministry of Housing, Utilities and Urban Communities (Egypt)",
        "license": "government publication; all rights reserved notice on site",
        "commercial_use": "reference-listing-only",
        "download": "official-pdf",
        "reason": (
            "Official MHUC 2026 bulletin PDF is stored as a dated government listing. "
            "Rows are not copied into selling rates."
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
