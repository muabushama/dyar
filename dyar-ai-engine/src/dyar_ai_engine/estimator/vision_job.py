"""CPU-only SmolVLM2 analysis of newly uploaded designs. Cache-first, cancellable."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.estimator.documents import saved_visual_evidence
from dyar_ai_engine.estimator.intake import StagedFile
from dyar_ai_engine.estimator.storage import now_utc, write_private
from dyar_ai_engine.estimator.types import Estimate, EstimateLine, EstimatorError, VisualStatus
from dyar_ai_engine.mvp.render_pages import load_render_deck
from dyar_ai_engine.mvp.vision_semantic import (
    LocalVlmClient,
    LocalVlmServer,
    ObservationCache,
    VisionCancelled,
    VisionEvidence,
    observe_deck,
    summarize_semantic,
)
from dyar_ai_engine.vision.errors import VisionAdapterError

JOB_FILE = "vision_job.json"
CANCEL_FILE = "vision_job.cancel"
EVIDENCE_FILE = "visual_evidence.json"
Status = Literal["idle", "running", "complete", "cancelled", "failed"]


class VisionJobState(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Status = "idle"
    document: str = ""
    total: int = 0
    analysed: int = 0
    cached: int = 0
    inferred: int = 0
    failed: int = 0
    current_page: int = 0
    error: str = ""
    at: str = ""
    views: int = 0
    present_families: list[str] = Field(default_factory=list)


def job_path(directory: Path) -> Path:
    return directory / JOB_FILE


def load_job(directory: Path) -> VisionJobState:
    path = job_path(directory)
    if not path.is_file():
        return VisionJobState()
    return VisionJobState.model_validate_json(path.read_text(encoding="utf-8"))


def request_cancel(directory: Path) -> None:
    write_private(directory / CANCEL_FILE, b"1\n")


def clear_cancel(directory: Path) -> None:
    path = directory / CANCEL_FILE
    if path.is_file():
        path.unlink()


def analyse_designs(
    *,
    artifact_root: Path,
    directory: Path,
    designs: list[StagedFile],
    client: LocalVlmClient | None = None,
    server: LocalVlmServer | None = None,
    on_progress: Callable[[VisionJobState], None] | None = None,
) -> VisionJobState:
    """Fill missing cache entries with the local vision model. Already cached pages are skipped."""
    if not designs:
        raise EstimatorError("لا يوجد ملف تصميم داخلي لتحليله.")
    clear_cancel(directory)
    cache = ObservationCache(artifact_root)
    state = VisionJobState(status="running", at=now_utc())
    _write_job(directory, state)
    owned = None
    try:
        decks: list[tuple[StagedFile, object]] = []
        missing = False
        for item in designs:
            try:
                deck = load_render_deck(item.path)
            except Exception as exc:
                raise EstimatorError("تعذر استخراج صفحات التصميم للتحليل البصري.") from exc
            decks.append((item, deck))
            state.total += len(deck.renders)
            if any(cache.get(render) is None for render in deck.renders):
                missing = True
        _write_job(directory, state)
        if client is None and missing:
            try:
                owned = server or LocalVlmServer.from_env()
                owned.__enter__()
                client = LocalVlmClient(owned.url)
            except VisionAdapterError as exc:
                raise EstimatorError(
                    "أوزان الرؤية المحلية غير متوفرة على هذا الجهاز. "
                    "شغّل scripts/fetch_vlm.sh ثم أعد التحليل. لا تُستخدم واجهات مدفوعة."
                ) from exc
        evidence: VisionEvidence | None = None
        for item, deck in decks:
            state.document = item.document.display_name
            _write_job(directory, state)
            if on_progress is not None:
                on_progress(state)

            def _on_result(observation, cached, *, current=state):
                current.analysed += 1
                current.current_page = 0 if observation is None else observation.page_number
                if cached:
                    current.cached += 1
                elif observation is not None:
                    current.inferred += 1
                else:
                    current.failed += 1
                current.at = now_utc()
                _write_job(directory, current)
                if on_progress is not None:
                    on_progress(current)

            found, failures = observe_deck(
                deck,
                cache=cache,
                client=client,
                on_result=_on_result,
                should_cancel=lambda: (directory / CANCEL_FILE).is_file(),
            )
            state.failed += failures
            if found:
                evidence = summarize_semantic(found, complete=failures == 0)
        if evidence is None:
            raise EstimatorError("لم يُنتج التحليل البصري أي ملاحظة قابلة للاستخدام.")
        write_private(
            directory / EVIDENCE_FILE,
            (evidence.model_dump_json(indent=2) + "\n").encode("utf-8"),
        )
        state.status = "complete"
        state.views = evidence.views
        state.present_families = sorted(evidence.present)
        state.at = now_utc()
        _write_job(directory, state)
        return state
    except VisionCancelled:
        state.status = "cancelled"
        state.error = "أُلغي التحليل البصري. الصفحات المحللة سابقاً بقيت في الذاكرة المؤقتة."
        state.at = now_utc()
        _write_job(directory, state)
        return state
    except EstimatorError as exc:
        state.status = "failed"
        state.error = str(exc)
        state.at = now_utc()
        _write_job(directory, state)
        raise
    finally:
        clear_cancel(directory)
        if owned is not None:
            owned.__exit__(None, None, None)


def overlay_visual_evidence(estimate: Estimate, directory: Path) -> Estimate:
    """Attach cached visual observations to matching lines. Never invents quantities."""
    path = directory / EVIDENCE_FILE
    if not path.is_file():
        return estimate
    evidence = VisionEvidence.model_validate_json(path.read_text(encoding="utf-8"))
    lines = [_attach(line, evidence) for line in estimate.lines]
    visual = _status_from_evidence(evidence, estimate)
    analysis = estimate.analysis.model_copy(update={"visual": visual})
    warnings = [
        item
        for item in estimate.warnings
        if "تحليل بصري" not in item and "صفحات التصميم لم تُحلَّل" not in item
    ]
    warnings.append(
        "تحليل بصري محلي: الملاحظات مرشحات للمراجعة وليست كميات ولا نطاقاً مؤكداً."
    )
    return estimate.model_copy(update={"lines": lines, "analysis": analysis, "warnings": warnings})


def design_files(directory: Path, estimate: Estimate) -> list[StagedFile]:
    found: list[StagedFile] = []
    for document in estimate.documents:
        if document.role != "design":
            continue
        path = directory / "inputs" / document.stored_name
        if not path.is_file():
            raise EstimatorError("ملف التصميم المحفوظ لهذه التشغيل غير موجود.")
        found.append(StagedFile(document=document, path=path, md5=""))
    return found


def refresh_visual_status(estimate: Estimate, artifact_root: Path, directory: Path) -> Estimate:
    staged = design_files(directory, estimate)
    statuses, _evidence = saved_visual_evidence(staged, artifact_root)
    analysis = estimate.analysis.model_copy(update={"visual": statuses})
    return estimate.model_copy(update={"analysis": analysis})


def _attach(line: EstimateLine, evidence: VisionEvidence) -> EstimateLine:
    pages = evidence.present.get(line.category)
    if not pages:
        return line
    tag = f"visual_observation:{line.category}:pages={','.join(str(item) for item in pages)}"
    if tag in line.evidence:
        return line
    return line.model_copy(update={"evidence": [*line.evidence, tag, "visual_not_a_quantity"]})


def _status_from_evidence(evidence: VisionEvidence, estimate: Estimate) -> list[VisualStatus]:
    names = [item.display_name for item in estimate.documents if item.role == "design"]
    document = names[0] if names else "تصميم"
    from dyar_ai_engine.estimator.types import VisualRoom

    rooms = [
        VisualRoom(
            label=room.label,
            pages=room.pages,
            present=[name for name, level in room.features.items() if level == "present"],
            uncertain=[name for name, level in room.features.items() if level == "uncertain"],
            from_document=room.label_source == "document_divider",
        )
        for room in evidence.rooms
    ]
    return [
        VisualStatus(
            document=document,
            renders=evidence.views,
            analysed=evidence.views,
            rooms=rooms,
            present=evidence.present,
        )
    ]


def _write_job(directory: Path, state: VisionJobState) -> None:
    write_private(job_path(directory), (state.model_dump_json(indent=2) + "\n").encode("utf-8"))
