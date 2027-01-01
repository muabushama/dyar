"""Local-only vision pilot. No remote API. Observable features only."""

from __future__ import annotations

import json
from pathlib import Path

from dyar_ai_engine.audit.identity import collect_project, list_project_folders
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.mvp.vision_providers import (
    DisabledGeminiProvider,
    DisabledOpenAIProvider,
    LocalHeuristicProvider,
    inspect_local_hardware,
)
from dyar_ai_engine.vision.extract_images import extract_page_bundles

PAGE_CAP = 8
IMAGE_CAP_PER_PAGE = 4


def run_vision_pilot(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
) -> dict[str, object]:
    lock = load_holdout_lock(artifact_root)
    holdout_id = str(lock["anon_id"]) if lock else None
    tree = dataset_tree_root(data_root, drive_folder_id)
    records = [
        collect_project(tree, folder, dataset_id="drive-real")
        for folder in list_project_folders(tree)
    ]
    target = next(
        (
            rec
            for rec in sorted(records, key=lambda item: item.anon_id)
            if rec.anon_id != holdout_id
            and any(item.role in {FileRole.PDF_3D, FileRole.PDF_2D} for item in rec.files)
        ),
        None,
    )
    if target is None:
        raise RuntimeError("no authorized development PDF for vision pilot")
    pdf = next(
        (item.path for item in target.files if item.role is FileRole.PDF_3D),
        None,
    ) or next(item.path for item in target.files if item.role is FileRole.PDF_2D)
    provider = LocalHeuristicProvider()
    gemini = DisabledGeminiProvider()
    openai = DisabledOpenAIProvider()
    bundles = extract_page_bundles(pdf)[:PAGE_CAP]
    observations: list[dict[str, object]] = []
    image_count = 0
    for bundle in bundles:
        for image in bundle.images[:IMAGE_CAP_PER_PAGE]:
            obs = provider.analyze_image(image, page_index=bundle.page_index)
            image_count += 1
            observations.append(
                {
                    "page_index": obs.page_index,
                    "families": obs.families,
                    "floor_finish": obs.floor_finish,
                    "wall_finish": obs.wall_finish,
                    "ceiling_features": obs.ceiling_features,
                    "moldings": obs.moldings,
                    "gypsum_board": obs.gypsum_board,
                    "lighting_types": obs.lighting_types,
                    "wood_elements": obs.wood_elements,
                    "bathroom_fixtures": obs.bathroom_fixtures,
                    "furniture": obs.furniture,
                    "uncertainty": obs.uncertainty,
                    "review": obs.review,
                    "provider": obs.provider,
                    "evidence": obs.evidence,
                    "invented_quantities": False,
                    "invented_brands": False,
                    "invented_hidden_works": False,
                }
            )
    payload = {
        "anon_id_prefix": target.anon_id[:8],
        "role": (
            "pdf_3d"
            if any(item.path == pdf and item.role is FileRole.PDF_3D for item in target.files)
            else "pdf_2d"
        ),
        "pages_opened": len(bundles),
        "image_sample_size": image_count,
        "page_cap": PAGE_CAP,
        "local_model_id": provider.model_id,
        "gemini_model_id_if_authorized": gemini.model_id,
        "openai_model_id_if_authorized": openai.model_id,
        "remote_api_called": False,
        "hardware": inspect_local_hardware(),
        "manual_verification": (
            "Open the same PDF pages. Confirm each listed family is visible. "
            "Reject brands, hidden MEP, and quantities. Mark review=true always for this heuristic."
        ),
        "observations": observations,
    }
    from dyar_ai_engine.mvp.vision_gemini import prepare_pilot

    payload["gemini_pilot"] = prepare_pilot(image_count=image_count, artifact_root=artifact_root)
    directory = artifact_root / "mvp" / "phase7c"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "vision-pilot.json"
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    payload["written"] = str(path)
    return payload
