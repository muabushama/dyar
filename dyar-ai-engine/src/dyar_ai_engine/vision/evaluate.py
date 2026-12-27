"""Precision/recall vs an engineer-reviewed golden. Family-level, exact keys."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from dyar_ai_engine.vision.types import CanonicalDesignVision, FeatureFamily, Metrics


class GoldenFeature(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_key: str
    family: FeatureFamily
    appearance: str | None = None
    in_contract_scope: bool | None = None


class GoldenVision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marker: str = "SYNTHETIC"
    review_status: str = "engineer_reviewed"
    reviewer: str
    features: list[GoldenFeature]


def family_keys(document: CanonicalDesignVision) -> set[tuple[str, str]]:
    return {
        (item.room_key, item.family)
        for item in document.features
        if item.appearance_status == "visible"
    }


def golden_keys(golden: GoldenVision) -> set[tuple[str, str]]:
    return {(item.room_key, item.family) for item in golden.features}


def precision_recall(predicted: set[tuple[str, str]], gold: set[tuple[str, str]]) -> Metrics:
    true_pos = predicted & gold
    false_pos = predicted - gold
    false_neg = gold - predicted
    precision = (
        Decimal(len(true_pos)) / Decimal(len(predicted)) if predicted else Decimal("0")
    )
    recall = Decimal(len(true_pos)) / Decimal(len(gold)) if gold else Decimal("1")
    quantum = Decimal("0.01")
    return Metrics(
        precision=format(precision.quantize(quantum), "f"),
        recall=format(recall.quantize(quantum), "f"),
        true_positives=len(true_pos),
        false_positives=len(false_pos),
        false_negatives=len(false_neg),
    )


def evaluate(document: CanonicalDesignVision, golden: GoldenVision) -> Metrics:
    return precision_recall(family_keys(document), golden_keys(golden))
