"""Run external learning on the checksummed private bundle. Writes artifacts outside git."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from dyar_ai_engine.evaluation.protocol import assert_frozen
from dyar_ai_engine.evaluation.strategies import builtin_experiments
from dyar_ai_engine.external.geometry_learn import train_swiss_geometry
from dyar_ai_engine.external.records import sha256_file
from dyar_ai_engine.external.room_quantity import train_pakistan_rooms
from dyar_ai_engine.external.semantic_match import train_semantic_matcher

REQUIRED_BUNDLE = (
    "MANIFEST.json",
    "SHA256SUMS",
    "geometry/rooms.parquet",
    "geometry/walls.parquet",
    "geometry/openings.parquet",
    "boq_pakistan/paired_rooms.parquet",
    "boq_pakistan/paired_room_items.parquet",
    "boq/boq_items.parquet",
    "boq_uganda/boq_items.parquet",
)


def verify_bundle(bundle: Path) -> dict[str, str]:
    missing = [name for name in REQUIRED_BUNDLE if not (bundle / name).is_file()]
    if missing:
        raise FileNotFoundError("missing bundle files: " + ", ".join(missing))
    sums = {}
    for line in (bundle / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        digest, name = line.split(None, 1)
        path = bundle / name
        if not path.is_file():
            raise FileNotFoundError(str(path))
        actual = sha256_file(path)
        if actual != digest:
            raise ValueError(f"checksum mismatch: {name}")
        sums[name] = actual
    return sums


def experiment_availability() -> dict[str, object]:
    experiments = builtin_experiments()
    return {
        "D": {
            "available": experiments["D"].factory is not None,
            "reason": (
                "matcher is fitted on external text only, but the frozen harness scores DYAR "
                "project folds; DYAR_DATA_ROOT is absent on this run and a terminology matcher "
                "does not emit fold predictions without changing frozen metric definitions"
            ),
        },
        "E": {
            "available": experiments["E"].factory is not None,
            "reason": (
                "Swiss Dwellings geometry is not paired with DYAR drawings or BOQ quantities; "
                "Pakistan pairs are 44 rooms, drawings are not in the bundle, and drawing "
                "measurements are not wired into prediction"
            ),
        },
        "F": {
            "available": experiments["F"].factory is not None,
            "reason": (
                "no external set in the downloaded bundle has both DYAR-style inputs and a full BOQ"
            ),
        },
        "default_strategy": "v1sel_median",
        "promoted": False,
        "protocol_hash": assert_frozen(),
    }


def run_training(
    *,
    bundle: Path,
    synonyms: Path,
    dyar_v3: Path,
    canonical: Path,
    out_dir: Path,
) -> dict[str, object]:
    checksums = verify_bundle(bundle)
    catalog = dyar_v3 / "boq_catalog.parquet"
    matching = canonical / "datasets" / "v1.1.0" / "item_matching.parquet"
    for path in (synonyms, catalog, matching):
        if not path.is_file():
            raise FileNotFoundError(str(path))
    out_dir.mkdir(parents=True, exist_ok=True)
    swiss = train_swiss_geometry(
        rooms_path=bundle / "geometry" / "rooms.parquet",
        walls_path=bundle / "geometry" / "walls.parquet",
        openings_path=bundle / "geometry" / "openings.parquet",
        out_dir=out_dir,
    )
    pakistan = train_pakistan_rooms(
        pairs_path=bundle / "boq_pakistan" / "paired_rooms.parquet",
        items_path=bundle / "boq_pakistan" / "paired_room_items.parquet",
        out_dir=out_dir,
    )
    matcher = train_semantic_matcher(
        matching_path=matching,
        turkey_path=bundle / "boq" / "boq_items.parquet",
        uganda_path=bundle / "boq_uganda" / "boq_items.parquet",
        synonyms_path=synonyms,
        dyar_catalog_path=catalog,
        dyar_matching_path=matching,
        out_dir=out_dir,
    )
    payload = {
        "bundle": str(bundle),
        "checksums_ok": True,
        "bundle_files": sorted(checksums),
        "swiss_geometry": swiss,
        "pakistan_rooms": pakistan,
        "matcher": matcher,
        "experiments": experiment_availability(),
        "holdout_opened": False,
        "blind_evaluation": False,
        "cubicasa_used": False,
    }
    (out_dir / "training_summary.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8"
    )
    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="dyar-ai-engine.external.train_external")
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--synonyms", type=Path, required=True)
    parser.add_argument("--dyar-v3", type=Path, required=True)
    parser.add_argument("--canonical", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    payload = run_training(
        bundle=args.bundle,
        synonyms=args.synonyms,
        dyar_v3=args.dyar_v3,
        canonical=args.canonical,
        out_dir=args.out,
    )
    print(json.dumps({"ok": True, "out": str(args.out), "experiments": payload["experiments"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
