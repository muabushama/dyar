from decimal import Decimal

from dyar_ai_engine.fixtures import (
    SYNTHETIC_MARKER,
    SYNTHETIC_PROJECT,
    load_synthetic_boq_rows,
    load_synthetic_quantities,
    write_workspace_fixtures,
)
from dyar_ai_engine.provenance import ObservationKind


def test_synthetic_rows_are_labelled() -> None:
    rows = load_synthetic_boq_rows()
    assert rows
    assert all(SYNTHETIC_PROJECT in row["project_code"] for row in rows)
    assert any(row["quantity"] == "" for row in rows)


def test_synthetic_quantities_preserve_missing() -> None:
    records = load_synthetic_quantities()
    missing = [r for r in records if r.value is None]
    measured = [r for r in records if r.provenance.kind is ObservationKind.MEASURED]
    assert missing
    assert measured
    assert measured[0].value == Decimal("20")


def test_write_workspace_fixtures(tmp_path) -> None:
    written = write_workspace_fixtures(tmp_path / "out")
    assert SYNTHETIC_MARKER == "SYNTHETIC"
    assert "boq_lines.csv" in written
    assert (tmp_path / "out" / "manifest.json").is_file()
