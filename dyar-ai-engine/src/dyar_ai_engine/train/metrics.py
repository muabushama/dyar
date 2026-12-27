"""Decimal metrics. Official numbers are OOF, never training-split scores."""

from __future__ import annotations

from decimal import Decimal, localcontext

from dyar_ai_engine.train.types import EstimatorScore, FeatureRow


def _ratio(num: int, den: int) -> Decimal | None:
    if den == 0:
        return None
    return (Decimal(num) / Decimal(den)).quantize(Decimal("0.0001"))


def classification_score(
    y_true: list[int], y_pred: list[int], *, unresolved: int, n_total: int
) -> EstimatorScore:
    tp = sum(1 for a, b in zip(y_true, y_pred, strict=True) if a == 1 and b == 1)
    fp = sum(1 for a, b in zip(y_true, y_pred, strict=True) if a == 0 and b == 1)
    fn = sum(1 for a, b in zip(y_true, y_pred, strict=True) if a == 1 and b == 0)
    precision = _ratio(tp, tp + fp)
    recall = _ratio(tp, tp + fn)
    f1 = None
    if precision is not None and recall is not None and (precision + recall) != 0:
        f1 = (2 * precision * recall / (precision + recall)).quantize(Decimal("0.0001"))
    return EstimatorScore(
        name="",
        precision=precision,
        recall=recall,
        f1=f1,
        unresolved=_ratio(unresolved, n_total) if n_total else None,
        n_scored=len(y_true),
    )


def regression_score(
    y_true: list[Decimal],
    y_pred: list[Decimal],
    *,
    unresolved: int,
    n_total: int,
    financial: list[Decimal] | None = None,
    financial_hat: list[Decimal] | None = None,
    project_true: dict[str, Decimal] | None = None,
    project_hat: dict[str, Decimal] | None = None,
) -> EstimatorScore:
    n = len(y_true)
    if n == 0:
        return EstimatorScore(name="", unresolved=_ratio(unresolved, n_total) if n_total else None)
    abs_err = [abs(a - b) for a, b in zip(y_true, y_pred, strict=True)]
    mae = (sum(abs_err) / Decimal(n)).quantize(Decimal("0.0001"))
    sq = sum((a - b) * (a - b) for a, b in zip(y_true, y_pred, strict=True))
    with localcontext() as ctx:
        ctx.prec = 28
        rmse = (sq / Decimal(n)).sqrt().quantize(Decimal("0.0001"))
    denom = sum(abs(a) for a in y_true)
    wape = (sum(abs_err) / denom).quantize(Decimal("0.0001")) if denom else None
    line_wape = None
    if financial and financial_hat and sum(abs(a) for a in financial):
        line_wape = (
            sum(abs(a - b) for a, b in zip(financial, financial_hat, strict=True))
            / sum(abs(a) for a in financial)
        ).quantize(Decimal("0.0001"))
    project_wape = None
    worst = None
    if project_true and project_hat:
        keys = [key for key in project_true if key in project_hat]
        if keys:
            abs_p = [abs(project_true[k] - project_hat[k]) for k in keys]
            den_p = sum(abs(project_true[k]) for k in keys)
            if den_p:
                project_wape = (sum(abs_p) / den_p).quantize(Decimal("0.0001"))
            per = []
            for key in keys:
                d = abs(project_true[key])
                if d:
                    per.append(abs(project_true[key] - project_hat[key]) / d)
            if per:
                worst = max(per).quantize(Decimal("0.0001"))
    return EstimatorScore(
        name="",
        mae=mae,
        rmse=rmse,
        wape=wape,
        line_financial_wape=line_wape,
        project_cost_wape=project_wape,
        worst_project_wape=worst,
        unresolved=_ratio(unresolved, n_total) if n_total else None,
        n_scored=n,
    )


def project_totals(
    rows: list[FeatureRow], preds: list[Decimal], *, attr: str
) -> tuple[dict[str, Decimal], dict[str, Decimal]]:
    true: dict[str, Decimal] = {}
    hat: dict[str, Decimal] = {}
    for row, pred in zip(rows, preds, strict=True):
        value = getattr(row, attr)
        if value is None:
            continue
        true[row.project_id] = true.get(row.project_id, Decimal("0")) + value
        hat[row.project_id] = hat.get(row.project_id, Decimal("0")) + pred
    return true, hat
