import json
from importlib import resources
from pathlib import Path

import numpy as np
import pytest

from dyar_ai_engine.vision.adapters import RemoteVisionAdapter
from dyar_ai_engine.vision.engine import analyze_render, analyze_synthetic_renders
from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError
from dyar_ai_engine.vision.evaluate import GoldenVision, family_keys
from dyar_ai_engine.vision.features import caption_mentions_hidden_install
from dyar_ai_engine.vision.hashes import average_hash, hamming_distance
from dyar_ai_engine.vision.synthetic import write_synthetic_render_pdf
from dyar_ai_engine.vision.types import FEATURE_FAMILIES
from dyar_ai_engine.vision.verify import ManualVerification, apply_verification


def test_synthetic_precision_recall_and_no_double_count(tmp_path: Path) -> None:
    run = analyze_synthetic_renders(tmp_path / "artifacts", tmp_path / "data")
    document = run.document
    assert document.remote_api is False
    assert document.training is False
    assert document.pdf_backend == "pypdf"
    assert document.renderer == "embedded_images"
    assert document.metrics is not None
    assert document.metrics.precision == "1.00"
    assert document.metrics.recall == "1.00"
    assert document.verified is True
    living_floors = [
        item
        for item in document.features
        if item.room_key == "living" and item.family == "floor_finish"
    ]
    assert len(living_floors) == 1
    assert document.duplicates_merged >= 1
    assert {room.room_key for room in document.rooms} >= {"living", "bathroom", "kitchen"}
    keys = family_keys(document)
    assert ("living", "furniture") in keys
    furniture = next(item for item in document.features if item.family == "furniture")
    assert furniture.in_contract_scope is None
    raw = resources.files("dyar_ai_engine.vision.goldens").joinpath("engineer_reviewed.json")
    golden = GoldenVision.model_validate(json.loads(raw.read_text(encoding="utf-8")))
    assert {item.family for item in golden.features} <= set(FEATURE_FAMILIES)


def test_no_brands_hidden_installs_or_dimensions(tmp_path: Path) -> None:
    run = analyze_synthetic_renders(tmp_path / "artifacts", tmp_path / "data")
    blob = " ".join(
        " ".join([item.appearance or "", *item.evidence]) for item in run.document.features
    ).casefold()
    assert "acme" not in blob
    assert "600x600" not in blob
    assert "waterproof" not in blob
    families = {item.family for item in run.document.features}
    assert "waterproofing" not in families
    assert caption_mentions_hidden_install("WATERPROOFING MEMBRANE")


def test_unreviewed_is_not_verified(tmp_path: Path) -> None:
    pdf = write_synthetic_render_pdf(tmp_path / "render.pdf")
    document = analyze_render(
        pdf,
        document_id="UNREV",
        artifact_root=tmp_path / "artifacts",
        review_status="unreviewed",
        write_artifacts=False,
    )
    assert document.verified is False
    assert document.metrics is None


def test_remote_adapter_forbidden() -> None:
    adapter = RemoteVisionAdapter()
    with pytest.raises(RemoteVisionForbiddenError, match="forbidden"):
        adapter.infer(np.zeros((8, 8, 3), dtype=np.uint8), "SYNTHETIC")


def test_manual_verification_requires_source(tmp_path: Path) -> None:
    run = analyze_synthetic_renders(tmp_path / "artifacts", tmp_path / "data")
    with pytest.raises(ValueError, match="source_uri"):
        apply_verification(
            run.document,
            ManualVerification(source_uri="  ", reviewer="x"),
        )
    first = run.document.features[0]
    updated = apply_verification(
        run.document,
        ManualVerification(
            source_uri="synthetic://spec-sheet",
            reviewer="SYNTHETIC reviewer",
            accepted_feature_ids=[first.feature_id],
            notes="verified against synthetic spec",
        ),
    )
    accepted = next(item for item in updated.features if item.feature_id == first.feature_id)
    assert accepted.spec_status == "verified_from_spec"
    assert updated.reviewer == "SYNTHETIC reviewer"


def test_near_duplicate_hashes() -> None:
    base = np.zeros((32, 32, 3), dtype=np.uint8)
    base[:, :] = (40, 90, 160)
    noisy = base.copy()
    noisy[0, 0] = (41, 91, 161)
    dist = hamming_distance(average_hash(base), average_hash(noisy))
    assert dist <= 10
