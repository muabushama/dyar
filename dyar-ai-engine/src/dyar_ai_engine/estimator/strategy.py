"""Swappable prediction strategy. A JSON file selects it; no application code changes.

Lookup order: explicit path, DYAR_STRATEGY_CONFIG, <artifact root>/strategy/active.json, default.
"""

from __future__ import annotations

import hashlib
import importlib
import os
import re
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from dyar_ai_engine.constants import __version__
from dyar_ai_engine.estimator.types import EstimatorError, HistoricalRange, StrategyRecord
from dyar_ai_engine.etl.versions import ETL_VERSION_ENV, etl_root, resolve_etl_version
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.predict import VISUAL_PIPELINES, _strategy, run_predict
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.types import PredictionResult
from dyar_ai_engine.mvp.vision_semantic import VisionEvidence

DEFAULT_PIPELINE = "v1sel_median"
ACTIVE_CONFIG = Path("strategy") / "active.json"
# v2 reads a hidden column as the contracted quantity in three projects, so runs default to v3.
DEFAULT_DATA_VERSION = "v3"
HISTORY_FILES = {
    "history_quantities": "contracted_quantities.parquet",
    "history_prices": "price_history.parquet",
    "history_catalog": "boq_catalog.parquet",
}
SYNONYMS_FILE = Path("external") / "extra_synonyms.json"
_ENTRY = re.compile(r"^dyar_ai_engine(\.[a-z_][a-z0-9_]*)+:[a-z_][a-z0-9_]*$")


class ArtifactPin(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str = Field(description="Relative to the artifact root")
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")


class StrategyConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = DEFAULT_PIPELINE
    version: str = "1"
    provider: str = "pipeline"
    pipeline: str | None = DEFAULT_PIPELINE
    artifacts: dict[str, ArtifactPin] = Field(default_factory=dict)
    data_version: str | None = Field(
        default=None, description="etl/<version>; DYAR_ETL_VERSION, then the default, when empty"
    )
    visual_evidence: Literal["never", "required"] = "never"
    visual_pipeline: str | None = "v1sel_v2qty_semantic"
    evaluation_file: str | None = None
    evaluation_key: str | None = None
    description_ar: str = "اختيار البنود المتكررة في المشروعات السابقة، مع وسيط الكميات التاريخية"


@dataclass
class StrategyInputs:
    """Everything a strategy may use. There is deliberately no certificate field."""

    artifact_root: Path
    work_directory: Path
    run_id: str
    context: InferenceContext
    drawings: list[Path]
    designs: list[Path]
    infos: list[Path]
    specs: list[Path]
    excluded_project: str | None
    holdout_project: str | None
    vision: VisionEvidence | None
    data_version: str
    artifacts: dict[str, Path] = field(default_factory=dict)


class Provider(Protocol):
    def __call__(self, inputs: StrategyInputs) -> PredictionResult: ...


@dataclass
class LoadedStrategy:
    config: StrategyConfig
    provider: Provider
    artifacts: dict[str, Path]
    config_sha256: str
    data_version: str

    def record(self, artifact_root: Path, result: PredictionResult) -> StrategyRecord:
        digests = {name: _sha256(path) for name, path in self.artifacts.items()}
        history = artifact_root / "etl" / self.data_version
        sources = {name: history / relative for name, relative in HISTORY_FILES.items()}
        for name, path in {**sources, "extra_synonyms": artifact_root / SYNONYMS_FILE}.items():
            if path.is_file():
                digests.setdefault(name, _sha256(path))
        return StrategyRecord(
            name=self.config.name,
            version=self.config.version,
            provider=self.config.provider,
            pipeline=self.config.pipeline if self.config.provider == "pipeline" else None,
            config_sha256=self.config_sha256,
            data_version=self.data_version,
            artifacts=digests,
            trained_models=result.models_trained,
            methods=result.baselines_used,
            engine_version=__version__,
        )


def load_strategy(
    artifact_root: Path, config_path: Path | None = None, *, visual: bool = False
) -> LoadedStrategy:
    config, raw = _read_config(artifact_root, config_path)
    if visual and config.visual_evidence != "required":
        config = _with_visual_candidates(config)
    data_version = _data_version(artifact_root, config)
    artifacts: dict[str, Path] = {}
    for name, pin in config.artifacts.items():
        path = _inside(artifact_root, pin.path)
        if not path.is_file():
            raise EstimatorError(f"ملف النموذج «{name}» غير موجود على هذا الجهاز.")
        if pin.sha256 and _sha256(path) != pin.sha256:
            raise EstimatorError(f"بصمة ملف النموذج «{name}» لا تطابق إعدادات الاستراتيجية.")
        artifacts[name] = path
    return LoadedStrategy(
        config=config,
        provider=_provider(config),
        artifacts=artifacts,
        config_sha256=hashlib.sha256(raw).hexdigest(),
        data_version=data_version,
    )


def historical_ranges(
    artifact_root: Path,
    *,
    excluded_project: str | None,
    holdout_project: str | None,
    data_version: str,
) -> tuple[dict[str, HistoricalRange], dict[str, HistoricalRange]]:
    """Spread of each item's quantity and rate across the projects the run may use."""
    index = load_index(
        artifact_root,
        exclude_anon_id=excluded_project,
        holdout_anon_id=holdout_project,
        etl_version=data_version,
    )
    quantities: dict[str, HistoricalRange] = {}
    rates: dict[str, HistoricalRange] = {}
    for item in index.items:
        for source, target in (
            (item.qty_by_project, quantities),
            (item.rate_by_project, rates),
        ):
            values: list[Decimal] = list(source.values())
            if values:
                target[item.catalog_key] = HistoricalRange(
                    projects=len(values), low=min(values), high=max(values)
                )
    return quantities, rates


def _read_config(artifact_root: Path, config_path: Path | None) -> tuple[StrategyConfig, bytes]:
    path = config_path
    if path is None and os.environ.get("DYAR_STRATEGY_CONFIG"):
        path = Path(os.environ["DYAR_STRATEGY_CONFIG"])
    if path is None:
        default = artifact_root / ACTIVE_CONFIG
        if not default.is_file():
            config = StrategyConfig()
            return config, config.model_dump_json().encode("utf-8")
        path = default
    if not path.is_file():
        raise EstimatorError("ملف إعدادات الاستراتيجية غير موجود.")
    raw = path.read_bytes()
    try:
        return StrategyConfig.model_validate_json(raw), raw
    except ValidationError as exc:
        raise EstimatorError("ملف إعدادات الاستراتيجية غير صحيح.") from exc


def _with_visual_candidates(config: StrategyConfig) -> StrategyConfig:
    if config.provider != "pipeline" or not config.visual_pipeline:
        raise EstimatorError("الاستراتيجية الحالية لا تدعم إضافة المرشحات البصرية.")
    return config.model_copy(
        update={
            "name": config.visual_pipeline,
            "pipeline": config.visual_pipeline,
            "visual_evidence": "required",
        }
    )


def _data_version(artifact_root: Path, config: StrategyConfig) -> str:
    chosen = config.data_version or os.environ.get(ETL_VERSION_ENV, "").strip()
    try:
        version = resolve_etl_version(chosen or DEFAULT_DATA_VERSION)
        etl_root(artifact_root, version)
    except ValueError as exc:
        raise EstimatorError("إصدار البيانات التاريخية المحدد غير معروف في هذا البرنامج.") from exc
    except FileNotFoundError as exc:
        raise EstimatorError(
            f"البيانات التاريخية المطلوبة (الإصدار {chosen or DEFAULT_DATA_VERSION}) "
            "غير موجودة على هذا الجهاز. اطلب تجهيزها من المسؤول التقني."
        ) from exc
    return version


def _provider(config: StrategyConfig) -> Provider:
    if config.provider == "pipeline":
        _check_pipeline(config)
        return _PipelineProvider(str(config.pipeline))
    # Config is data: it may only name code that already ships inside this package.
    if not _ENTRY.fullmatch(config.provider):
        raise EstimatorError("مزود الاستراتيجية يجب أن يكون دالة داخل dyar_ai_engine.")
    module_name, _, function = config.provider.partition(":")
    try:
        return getattr(importlib.import_module(module_name), function)
    except (ImportError, AttributeError) as exc:
        raise EstimatorError("مزود الاستراتيجية غير موجود في هذا الإصدار.") from exc


def _check_pipeline(config: StrategyConfig) -> None:
    name = config.pipeline or ""
    # run_predict silently falls back to v2 for a name it does not know.
    if not name or (_strategy(name) == _strategy("\0") and name != "v2"):
        raise EstimatorError("اسم الاستراتيجية غير معروف في هذا الإصدار.")
    if name in VISUAL_PIPELINES and config.visual_evidence != "required":
        raise EstimatorError("هذه الاستراتيجية تحتاج visual_evidence = required.")


@dataclass
class _PipelineProvider:
    pipeline: str

    def __call__(self, inputs: StrategyInputs) -> PredictionResult:
        return run_predict(
            artifact_root=inputs.artifact_root,
            drawing=inputs.drawings[0] if inputs.drawings else None,
            design=inputs.designs[0] if inputs.designs else None,
            info=inputs.infos[0] if inputs.infos else None,
            exclude_anon_id=inputs.excluded_project,
            holdout_anon_id=inputs.holdout_project,
            run_id=inputs.run_id,
            pipeline=self.pipeline,
            emit_excel=False,
            vision=inputs.vision if self.pipeline in VISUAL_PIPELINES else None,
            context=inputs.context,
            directory=inputs.work_directory,
            etl_version=inputs.data_version,
        ).result


def _inside(root: Path, relative: str) -> Path:
    path = (root / relative).resolve()
    if Path(relative).is_absolute() or not path.is_relative_to(root.resolve()):
        raise EstimatorError("مسار ملف النموذج يجب أن يكون داخل مجلد النماذج.")
    return path


def _sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()
