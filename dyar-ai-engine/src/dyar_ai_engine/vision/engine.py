"""Interior design vision pipeline. Local CPU only. No invented specs."""

from __future__ import annotations

from dataclasses import dataclass
from importlib import resources
from pathlib import Path

import cv2

from dyar_ai_engine.pdf import load_pdf_backend
from dyar_ai_engine.vision.adapters import NullAdapter, VisionAdapter, load_local_adapter
from dyar_ai_engine.vision.aggregate import dedupe_features, rooms_from_views
from dyar_ai_engine.vision.classify import classify_room, classify_section
from dyar_ai_engine.vision.evaluate import GoldenVision, evaluate
from dyar_ai_engine.vision.extract_images import extract_page_bundles, write_view_png
from dyar_ai_engine.vision.features import caption_mentions_hidden_install, features_from_views
from dyar_ai_engine.vision.hashes import average_hash, color_mood, mark_duplicates, mean_bgr
from dyar_ai_engine.vision.render import composite_page, load_page_renderer
from dyar_ai_engine.vision.synthetic import write_synthetic_render_pdf
from dyar_ai_engine.vision.types import CanonicalDesignVision, RenderView, ReviewStatus


@dataclass
class VisionRun:
    document: CanonicalDesignVision
    artifact_dir: Path | None


def analyze_render(
    path: Path,
    *,
    document_id: str,
    artifact_root: Path,
    marker: str = "SYNTHETIC",
    review_status: ReviewStatus = "unreviewed",
    reviewer: str | None = None,
    adapter: VisionAdapter | None = None,
    write_artifacts: bool = True,
    golden: GoldenVision | None = None,
) -> CanonicalDesignVision:
    backend = load_pdf_backend()
    renderer = load_page_renderer()
    local_adapter = adapter if adapter is not None else load_local_adapter(artifact_root)
    if not local_adapter.local_only:
        raise RuntimeError("remote vision adapters are forbidden")
    try:
        bundles = extract_page_bundles(path)
    except Exception:
        document = CanonicalDesignVision(
            document_id=document_id,
            marker=marker,
            pdf_backend=backend.name,
            renderer=renderer.name,
            remote_api=False,
            training=False,
            review_status=review_status,
            reviewer=reviewer,
            incomplete=["unreadable-pdf"],
            notes="Phase 4 design vision. Appearance is not a verified spec. No remote APIs.",
        )
        document.verified = False
        if write_artifacts:
            _write_json(document, artifact_root)
        return document
    views: list[RenderView] = []
    incomplete: list[str] = []
    conflicts: list[str] = []
    hidden_ignored = False
    page_dir = artifact_root / "vision" / "pages" / document_id
    overlay_dir = artifact_root / "vision" / "overlays"
    view_index = 0
    for bundle in bundles:
        images = list(bundle.images)
        if not images:
            raster = renderer.rasterize(path, bundle.page_index)
            if raster is not None:
                images = [raster]
        if not images:
            incomplete.append(f"page-{bundle.page_index}-no-image")
        room_key = classify_room(bundle.text)
        section = classify_section(bundle.text)
        if write_artifacts and images:
            preview = composite_page(images)
            overlay_dir.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(overlay_dir / f"{document_id}-p{bundle.page_index}.png"), preview)
        for image in images:
            view_id = f"view-{view_index}"
            artifact_path = None
            if write_artifacts:
                artifact_path = str(write_view_png(image, page_dir, view_id))
            views.append(
                RenderView(
                    view_id=view_id,
                    page_index=bundle.page_index,
                    room_key=room_key,
                    section=section,
                    ahash=average_hash(image),
                    mean_bgr=mean_bgr(image),
                    artifact_path=artifact_path,
                    caption_text=bundle.text,
                    color_mood=color_mood(image),
                    evidence=[f"page={bundle.page_index}", f"renderer={renderer.name}"],
                )
            )
            extra = local_adapter.infer(image, bundle.text)
            _ = extra
            view_index += 1
        if caption_mentions_hidden_install(bundle.text):
            hidden_ignored = True
    views, merged = mark_duplicates(views)
    source_uri = f"file://{path.name}"
    features = dedupe_features(features_from_views(views, source_uri=source_uri))
    rooms = rooms_from_views(views)
    document = CanonicalDesignVision(
        document_id=document_id,
        marker=marker,
        pdf_backend=backend.name,
        renderer=renderer.name,
        remote_api=False,
        training=False,
        review_status=review_status,
        reviewer=reviewer,
        rooms=rooms,
        views=views,
        features=features,
        duplicates_merged=merged,
        conflicts=conflicts,
        incomplete=sorted(set(incomplete)),
        artifact_dir=str(page_dir) if write_artifacts else None,
        notes=(
            "Phase 4 design vision. Appearance is not a verified spec. No remote APIs."
            + (" Hidden-install words ignored." if hidden_ignored else "")
        ),
    )
    if golden is not None:
        document.metrics = evaluate(document, golden)
    if write_artifacts:
        _write_json(document, artifact_root)
    document.verified = _verified(document)
    return document


def analyze_synthetic_renders(artifact_root: Path, data_root: Path) -> VisionRun:
    pdf = write_synthetic_render_pdf(data_root / "synthetic-design-render.pdf")
    raw = resources.files("dyar_ai_engine.vision.goldens").joinpath("engineer_reviewed.json")
    golden = GoldenVision.model_validate_json(raw.read_text(encoding="utf-8"))
    document = analyze_render(
        pdf,
        document_id="SYN-VIS-001",
        artifact_root=artifact_root,
        marker="SYNTHETIC",
        review_status="engine_synthetic",
        adapter=NullAdapter(),
        golden=golden,
    )
    return VisionRun(document=document, artifact_dir=Path(document.artifact_dir or artifact_root))


def _write_json(document: CanonicalDesignVision, artifact_root: Path) -> Path:
    directory = artifact_root / "vision" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{document.document_id}.json"
    path.write_text(document.model_dump_json(indent=2), encoding="utf-8")
    return path


def _verified(document: CanonicalDesignVision) -> bool:
    if document.remote_api or document.training:
        return False
    if document.review_status == "unreviewed":
        return False
    if document.metrics is None:
        return False
    if document.metrics.precision != "1.00" or document.metrics.recall != "1.00":
        return False
    if document.review_status == "engine_synthetic":
        return document.marker == "SYNTHETIC"
    if document.review_status == "engineer_reviewed":
        return bool(document.reviewer)
    return False
