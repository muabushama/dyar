"""Prepared Gemini vision pilot. Remote calls stay off without owner authorization."""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import asdict
from pathlib import Path

from dyar_ai_engine.mvp.vision_providers import VisionObservation
from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError

PROPOSED_MODEL = "gemini-3.5-flash-lite"
AUTH_VALUE = "owner-approved"
MAX_IMAGES = 20
MAX_REQUESTS = 20
MAX_RETRIES = 2
MAX_SPEND_USD = 1.00
INPUT_USD_PER_M = 0.30
OUTPUT_USD_PER_M = 2.50
TOKENS_PER_IMAGE_EST = 258
PROMPT_TOKENS_EST = 400
OUTPUT_TOKENS_EST = 250

STRUCTURED_SCHEMA = {
    "type": "object",
    "required": [
        "room_type",
        "floor_finish",
        "wall_finish",
        "uncertainty",
        "review",
        "invented_hidden_works",
        "invented_quantities",
        "invented_brands",
    ],
    "properties": {
        "room_type": {"type": ["string", "null"]},
        "floor_finish": {"type": ["string", "null"]},
        "wall_finish": {"type": ["string", "null"]},
        "wall_panels": {"type": "boolean"},
        "decorative_moldings": {"type": "boolean"},
        "gypsum_board": {"type": "boolean"},
        "ceiling_designs": {"type": "array", "items": {"type": "string"}},
        "lighting_fixtures": {"type": "array", "items": {"type": "string"}},
        "doors_windows": {"type": "array", "items": {"type": "string"}},
        "bathroom_fixtures": {"type": "array", "items": {"type": "string"}},
        "built_in_furniture": {"type": "array", "items": {"type": "string"}},
        "kitchen_cabinetry": {"type": "boolean"},
        "written_dimensions": {"type": "array", "items": {"type": "string"}},
        "visible_material_specs": {"type": "array", "items": {"type": "string"}},
        "families": {"type": "array", "items": {"type": "string"}},
        "uncertainty": {"type": "string", "enum": ["low", "medium", "high"]},
        "review": {"type": "boolean"},
        "invented_hidden_works": {"type": "boolean"},
        "invented_quantities": {"type": "boolean"},
        "invented_brands": {"type": "boolean"},
        "evidence": {"type": "array", "items": {"type": "string"}},
    },
}


def remote_authorized() -> bool:
    flag = os.environ.get("DYAR_VISION_REMOTE_AUTHORIZED", "").strip()
    key = os.environ.get("DYAR_GEMINI_API_KEY", "").strip()
    return flag == AUTH_VALUE and bool(key)


def estimate_cost_usd(n_images: int) -> dict[str, object]:
    n = min(max(n_images, 0), MAX_IMAGES)
    input_tokens = n * TOKENS_PER_IMAGE_EST + PROMPT_TOKENS_EST
    output_tokens = n * OUTPUT_TOKENS_EST
    cost = (input_tokens / 1_000_000) * INPUT_USD_PER_M + (
        output_tokens / 1_000_000
    ) * OUTPUT_USD_PER_M
    return {
        "images": n,
        "estimated_input_tokens": input_tokens,
        "estimated_output_tokens": output_tokens,
        "estimated_usd": round(cost, 4),
        "hard_cap_usd": MAX_SPEND_USD,
        "within_cap": cost <= MAX_SPEND_USD,
        "pricing_source": "https://ai.google.dev/gemini-api/docs/pricing",
        "model": os.environ.get("DYAR_GEMINI_VISION_MODEL", PROPOSED_MODEL),
        "input_usd_per_million": INPUT_USD_PER_M,
        "output_usd_per_million": OUTPUT_USD_PER_M,
        "invoice": False,
    }


def image_digest(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def cache_path(artifact_root: Path, digest: str) -> Path:
    directory = artifact_root / "mvp" / "vision-cache"
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{digest}.json"


def validate_observation(payload: dict[str, object]) -> VisionObservation:
    if payload.get("invented_hidden_works") or payload.get("invented_quantities"):
        raise ValueError("vision payload invented hidden works or quantities")
    if payload.get("invented_brands"):
        raise ValueError("vision payload invented brands")
    return VisionObservation(
        room_type=_opt_str(payload.get("room_type")),
        floor_finish=_opt_str(payload.get("floor_finish")),
        wall_finish=_opt_str(payload.get("wall_finish")),
        ceiling_features=list(payload.get("ceiling_designs") or []),
        moldings=payload.get("decorative_moldings")
        if isinstance(payload.get("decorative_moldings"), bool)
        else None,
        gypsum_board=payload.get("gypsum_board")
        if isinstance(payload.get("gypsum_board"), bool)
        else None,
        lighting_types=list(payload.get("lighting_fixtures") or []),
        wood_elements=payload.get("wall_panels")
        if isinstance(payload.get("wall_panels"), bool)
        else None,
        bathroom_fixtures=list(payload.get("bathroom_fixtures") or []),
        furniture=list(payload.get("built_in_furniture") or []),
        families=list(payload.get("families") or []),
        evidence=list(payload.get("evidence") or ["gemini-structured"]),
        uncertainty=str(payload.get("uncertainty") or "high"),
        review=bool(payload.get("review", True)),
        provider="gemini",
        wall_panels=payload.get("wall_panels")
        if isinstance(payload.get("wall_panels"), bool)
        else None,
        kitchen_cabinetry=payload.get("kitchen_cabinetry")
        if isinstance(payload.get("kitchen_cabinetry"), bool)
        else None,
        doors_windows=list(payload.get("doors_windows") or []),
        written_dimensions=list(payload.get("written_dimensions") or []),
        visible_material_specs=list(payload.get("visible_material_specs") or []),
    )


def _opt_str(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def prepare_pilot(*, image_count: int, artifact_root: Path) -> dict[str, object]:
    model = os.environ.get("DYAR_GEMINI_VISION_MODEL", PROPOSED_MODEL)
    return {
        "proposed_model": model,
        "secret": "DYAR_GEMINI_API_KEY",
        "authorization_env": "DYAR_VISION_REMOTE_AUTHORIZED=owner-approved",
        "provider_env": "DYAR_VISION_PROVIDER=gemini",
        "authorized_now": remote_authorized(),
        "remote_api_called": False,
        "max_images": MAX_IMAGES,
        "max_requests": MAX_REQUESTS,
        "max_retries": MAX_RETRIES,
        "max_spend_usd": MAX_SPEND_USD,
        "cost": estimate_cost_usd(image_count),
        "schema": STRUCTURED_SCHEMA,
        "cache_dir": str(artifact_root / "mvp" / "vision-cache"),
        "privacy": (
            "Page rasters would leave this machine and be processed by Google. "
            "Paid tier: used to improve Google products = No on the public pricing table "
            "for gemini-3.5-flash-lite. Prefer contractual no-training and deletion window."
        ),
        "data_retention": "Private SHA-256 response cache under DYAR_ARTIFACT_ROOT only.",
        "graceful_failure": (
            "RemoteVisionForbiddenError unless owner-approved; cache hits reuse JSON."
        ),
    }


class PreparedGeminiProvider:
    name = "gemini"
    local_only = False
    enabled = False
    model_id = os.environ.get("DYAR_GEMINI_VISION_MODEL", PROPOSED_MODEL)
    secret_name = "DYAR_GEMINI_API_KEY"

    def analyze_image(self, image, *, page_index: int) -> VisionObservation:
        raise RemoteVisionForbiddenError(
            "Gemini vision disabled until DYAR_VISION_REMOTE_AUTHORIZED=owner-approved "
            "and DYAR_GEMINI_API_KEY are set. No remote call was made."
        )


def write_cache(path: Path, observation: VisionObservation) -> None:
    path.write_text(json.dumps(asdict(observation), ensure_ascii=False, indent=2) + "\n")
