"""Built-in strategies. A missing experiment is recorded, not invented."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from statistics import mean

from dyar_ai_engine.evaluation.fold import FoldData, Strategy
from dyar_ai_engine.mvp.estimate import estimate_line
from dyar_ai_engine.mvp.infer import extract_inference
from dyar_ai_engine.mvp.predict import run_predict
from dyar_ai_engine.mvp.render_pages import find_design_deck
from dyar_ai_engine.mvp.select import nearest_projects, select_items
from dyar_ai_engine.mvp.types import PredictedLine, PredictionResult
from dyar_ai_engine.mvp.vision_compare import semantic_evidence

Factory = Callable[[], Strategy]


@dataclass(frozen=True)
class Experiment:
    code: str
    name: str
    factory: Factory | None
    unavailable: str | None = None


class PipelineStrategy:
    def __init__(self, pipeline: str, *, vision: bool = False) -> None:
        self.pipeline = pipeline
        self.vision = vision

    def fit(self, fold: FoldData) -> None:
        return None

    def predict(self, fold: FoldData) -> PredictionResult:
        docs = fold.documents
        pipeline = self.pipeline
        evidence = None
        identity = None
        if self.vision:
            found = find_design_deck(list(docs.pdfs) or docs.paths())
            if found is None:
                pipeline = "v1sel_v2qty"
            else:
                evidence = semantic_evidence(found[1], fold.artifact_root, run_missing=False)
        if pipeline in {"v1sel_v2qty_canonical", "v1sel_median_canonical"}:
            from dyar_ai_engine.canonical.mapping import IdentityMap as CanonicalIdentity

            if not fold.identity_entries:
                raise RuntimeError("canonical experiment needs an identity map")
            identity = CanonicalIdentity(canonical=dict(fold.identity_entries))
        return run_predict(
            artifact_root=fold.artifact_root,
            drawing=docs.drawing,
            design=docs.design,
            info=docs.info,
            exclude_anon_id=fold.project_id,
            holdout_anon_id=None,
            pipeline=pipeline,
            emit_excel=False,
            vision=evidence,
            identity=identity,
            etl_version=fold.etl_version,
        ).result


class FrequencyStrategy:
    """Item-frequency baseline. Quantity and rate are the training-fold medians."""

    def __init__(self, k: int = 2) -> None:
        self.k = k

    def fit(self, fold: FoldData) -> None:
        return None

    def predict(self, fold: FoldData) -> PredictionResult:
        index = fold.history()
        lines = [_median_line(item) for item in select_items(index.items, min_projects=self.k)]
        return _result(fold, lines, pipeline=f"frequency-k{self.k}")


class NestedFrequencyStrategy:
    """Chooses k on inner folds only, then predicts the outer project."""

    def __init__(self) -> None:
        self.k = 2

    def fit(self, fold: FoldData) -> None:
        best_k, best = 1, -1.0
        for k in range(1, len(fold.train_ids) + 1):
            scores = []
            for inner in fold.inner_folds():
                result = FrequencyStrategy(k).predict(inner)
                scores.append(float(inner.score(result)["required"]["f1"]))  # type: ignore[index]
            average = mean(scores) if scores else 0.0
            if average > best:
                best, best_k = average, k
        self.k = best_k

    def predict(self, fold: FoldData) -> PredictionResult:
        return FrequencyStrategy(self.k).predict(fold)


class HistoricalMedianStrategy:
    """Same items as the frequency baseline at k=2; quantity is always the historical median."""

    def fit(self, fold: FoldData) -> None:
        return None

    def predict(self, fold: FoldData) -> PredictionResult:
        return FrequencyStrategy(2).predict(fold)


class NearestProjectStrategy:
    def fit(self, fold: FoldData) -> None:
        return None

    def predict(self, fold: FoldData) -> PredictionResult:
        docs = fold.documents
        ctx = extract_inference(info=docs.info, drawing=docs.drawing, design=docs.design)
        index = fold.history()
        nearest = nearest_projects(index, ctx.family_set(), k=1)
        keys = index.project_keys.get(nearest[0], set()) if nearest else set()
        by_key = {item.catalog_key: item for item in index.items}
        lines = []
        for key in sorted(keys):
            item = by_key.get(key)
            if item is None:
                continue
            quantity = item.qty_by_project.get(nearest[0]) if nearest else None
            line = estimate_line(item, ctx, inclusion="required", reason="nearest-project")
            if quantity is not None:
                total = (
                    (quantity * line.unit_rate).quantize(Decimal("0.01"))
                    if line.unit_rate is not None
                    else None
                )
                line = line.model_copy(
                    update={
                        "quantity": quantity,
                        "quantity_method": "similar_project",
                        "line_total": total,
                        "total_complete": total is not None,
                    }
                )
            lines.append(line)
        return _result(fold, lines, pipeline="nearest-project")


def _baseline() -> PipelineStrategy:
    return PipelineStrategy("v1")


def _default() -> PipelineStrategy:
    return PipelineStrategy("v1sel_v2qty")


def _semantic() -> PipelineStrategy:
    return PipelineStrategy("v1sel_v2qty_semantic", vision=True)


def _median_quantities() -> PipelineStrategy:
    return PipelineStrategy("v1sel_median")


def _canonical() -> PipelineStrategy:
    return PipelineStrategy("v1sel_v2qty_canonical")


def _canonical_median() -> PipelineStrategy:
    return PipelineStrategy("v1sel_median_canonical")


def _engineering_median() -> PipelineStrategy:
    return PipelineStrategy("v1sel_median_eng")


def _external_qty() -> PipelineStrategy:
    return PipelineStrategy("v1sel_median_eng_ext")


def _finance_median() -> PipelineStrategy:
    return PipelineStrategy("v1sel_median_billed")


class SupervisedMedianStrategy:
    """Use the saved fold's item selection. Quantity is the historical median."""

    def __init__(self) -> None:
        from dyar_ai_engine.train.supervised_plugin import SupervisedStrategy

        self.inner = SupervisedStrategy()

    def fit(self, fold: FoldData) -> None:
        self.inner.fit(fold)
        if self.inner.fitted is not None:
            self.inner.fitted.qty_choice = "median"
            self.inner.fitted.rate_choice = "median"

    def predict(self, fold: FoldData) -> PredictionResult:
        return self.inner.predict(fold)


class CombinedFinalStrategy:
    """Supervised selection with drawing quantities where validated, else the median."""

    def __init__(self) -> None:
        self.selector = SupervisedMedianStrategy()

    def fit(self, fold: FoldData) -> None:
        self.selector.fit(fold)

    def predict(self, fold: FoldData) -> PredictionResult:
        selected = self.selector.predict(fold)
        docs = fold.documents
        ctx = extract_inference(
            info=docs.info,
            drawing=docs.drawing,
            design=docs.design,
            engineering=True,
        )
        # External wall-to-floor and billed-rate fill were scored and did not improve
        # quantity or cost. Keep drawing engineering where validated, else the median.
        index = fold.history()
        by_key = {item.catalog_key: item for item in index.items}
        lines = []
        for line in selected.lines:
            item = by_key.get(line.item_code)
            if item is None:
                lines.append(line)
                continue
            lines.append(
                estimate_line(
                    item,
                    ctx,
                    inclusion=line.inclusion,
                    reason="owner_hybrid",
                    qty_mode="eng",
                )
            )
        return _result(fold, lines, pipeline="owner-hybrid")


class CombinedSupportedStrategy:
    """Supervised item selection, engineering quantity where validated, else median."""

    def __init__(self) -> None:
        self.selector = SupervisedMedianStrategy()

    def fit(self, fold: FoldData) -> None:
        self.selector.fit(fold)

    def predict(self, fold: FoldData) -> PredictionResult:
        selected = self.selector.predict(fold)
        docs = fold.documents
        ctx = extract_inference(
            info=docs.info,
            drawing=docs.drawing,
            design=docs.design,
            engineering=True,
        )
        index = fold.history()
        by_key = {item.catalog_key: item for item in index.items}
        lines = []
        for line in selected.lines:
            item = by_key.get(line.item_code)
            if item is None:
                lines.append(line)
                continue
            lines.append(
                estimate_line(
                    item,
                    ctx,
                    inclusion=line.inclusion,
                    reason="combined_supported",
                    qty_mode="eng",
                )
            )
        return _result(fold, lines, pipeline="combined-supported")


def _supervised_median() -> SupervisedMedianStrategy:
    return SupervisedMedianStrategy()


def _combined_supported() -> CombinedSupportedStrategy:
    return CombinedSupportedStrategy()


def _frequency() -> FrequencyStrategy:
    return FrequencyStrategy(2)


def builtin_experiments() -> dict[str, Experiment]:
    return {
        "A": Experiment("A", "historical baseline", _baseline),
        "B": Experiment("B", "current default", _default),
        "C": Experiment("C", "corrected DYAR taxonomy", _canonical),
        "D": Experiment(
            "D",
            "external taxonomy",
            None,
            "needs a grouped external catalog and a frozen family map",
        ),
        "E": Experiment(
            "E",
            "external geometry",
            None,
            "needs paired drawings with measured quantities, grouped by source building",
        ),
        "F": Experiment(
            "F",
            "external paired projects",
            None,
            "needs external projects with both inputs and a BOQ, grouped by source",
        ),
        "G": Experiment("G", "cached semantic vision", _semantic),
        "H": Experiment(
            "H",
            "trained ML components",
            None,
            "needs one fitted artifact per fold, with provenance naming the training projects",
        ),
        "I": Experiment(
            "I",
            "combined hybrid",
            None,
            "needs the scored outputs of the components it combines",
        ),
        "frequency": Experiment("frequency", "item-frequency k=2", _frequency),
        "nested-frequency": Experiment(
            "nested-frequency", "nested choice of k", NestedFrequencyStrategy
        ),
        "historical-median": Experiment(
            "historical-median", "historical median quantities", HistoricalMedianStrategy
        ),
        "v1sel_median": Experiment(
            "v1sel_median", "default selection with median quantities", _median_quantities
        ),
        "sup_median": Experiment(
            "sup_median", "supervised selection with median quantities", _supervised_median
        ),
        "canon_median": Experiment(
            "canon_median", "canonical identities with median quantities", _canonical_median
        ),
        "eng_median": Experiment(
            "eng_median", "engineering quantities with median fallback", _engineering_median
        ),
        "ext_qty": Experiment(
            "ext_qty", "external quantity factors with drawing then median", _external_qty
        ),
        "finance_median": Experiment(
            "finance_median", "billed rates fill missing historical medians", _finance_median
        ),
        "owner_hybrid": Experiment(
            "owner_hybrid",
            "supervised selection with drawing quantities then median",
            CombinedFinalStrategy,
        ),
        "hybrid_supported": Experiment(
            "hybrid_supported", "combined supported selection and quantities", _combined_supported
        ),
        "nearest-project": Experiment(
            "nearest-project", "copy the nearest training project", NearestProjectStrategy
        ),
    }


def _median_line(item) -> PredictedLine:
    quantity = item.qty_median
    rate = item.rate_median
    total = None
    complete = False
    if quantity is not None and rate is not None:
        total = (quantity * rate).quantize(Decimal("0.01"))
        complete = True
    return PredictedLine(
        item_code=item.catalog_key,
        description_ar=item.description,
        category=item.family,
        unit=item.unit,
        quantity=quantity,
        quantity_method="historical_retrieval" if quantity is not None else "unknown",
        unit_rate=rate,
        unit_rate_source="historical_reference" if rate is not None else "unknown",
        line_total=total,
        evidence=[f"historical_median projects={item.project_count}"],
        review_status="ok" if complete else "unresolved",
        missing=[] if complete else ["quantity" if quantity is None else "unit_rate"],
        total_complete=complete,
        inclusion="required",
    )


def _result(fold: FoldData, lines: list[PredictedLine], *, pipeline: str) -> PredictionResult:
    categories: dict[str, Decimal | None] = {}
    incomplete: set[str] = set()
    for line in lines:
        if line.inclusion != "required":
            continue
        if not line.total_complete or line.line_total is None:
            incomplete.add(line.category)
            categories.setdefault(line.category, None)
            continue
        if line.category in incomplete:
            continue
        known = categories.get(line.category) or Decimal("0")
        categories[line.category] = known + line.line_total
    for name in incomplete:
        categories[name] = None
    complete = [line for line in lines if line.total_complete and line.line_total is not None]
    total = sum((line.line_total or Decimal("0") for line in complete), Decimal("0"))
    return PredictionResult(
        run_id=f"{pipeline}-{fold.project_id[5:9]}",
        target_anon_id=fold.project_id,
        lines=lines,
        category_totals=categories,
        project_total=total if complete and len(complete) == len(lines) else None,
        project_total_complete=bool(complete) and len(complete) == len(lines),
        pipeline=pipeline,
        training=False,
    )
