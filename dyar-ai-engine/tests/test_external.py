from pathlib import Path

from dyar_ai_engine.etl.taxonomy import classify_family, set_extra_synonyms
from dyar_ai_engine.external.ingest import ingest_external
from dyar_ai_engine.external.learn import apply_external_taxonomy
from dyar_ai_engine.external.registry import REGISTRY


def test_cubicasa_excluded_non_commercial() -> None:
    cubi = next(row for row in REGISTRY if row["id"] == "cubicasa5k")
    assert cubi["commercial_use"] == "no"
    assert cubi["download"] == "excluded"


def test_ingest_maps_catalog_not_projects(tmp_path: Path) -> None:
    root = tmp_path / "ext" / "cwicr"
    root.mkdir(parents=True)
    src = Path("tests/fixtures/synthetic/cwicr_mini.csv")
    if not src.is_file():
        src = Path(__file__).parent / "fixtures" / "synthetic" / "cwicr_mini.csv"
    (root / "DDC_CWICR_AR_DUBAI_Catalog.csv").write_text(
        src.read_text(encoding="utf-8"), encoding="utf-8"
    )
    artifacts = tmp_path / "art"
    payload = ingest_external(external_root=tmp_path / "ext", artifact_root=artifacts)
    assert payload["independent_projects"] == 0
    assert payload["prices_used_as_egyptian"] is False
    assert payload["canonical_items"] >= 3
    apply_external_taxonomy(artifacts)
    set_extra_synonyms([])
    assert classify_family("أسقف معلقة داخلية") == "gypsum_ceiling"
    assert classify_family("بلاط حمام") == "ceramic_tile"
