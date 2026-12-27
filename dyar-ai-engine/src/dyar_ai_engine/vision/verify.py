"""Manual verification. Specs become verified only with a source_uri."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.vision.types import CanonicalDesignVision, DesignFeature, ReviewStatus


class ManualVerification(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_uri: str
    reviewer: str
    accepted_feature_ids: list[str] = Field(default_factory=list)
    rejected_feature_ids: list[str] = Field(default_factory=list)
    added: list[DesignFeature] = Field(default_factory=list)
    notes: str = ""
    review_status: ReviewStatus = "engineer_reviewed"


def apply_verification(
    document: CanonicalDesignVision, verification: ManualVerification
) -> CanonicalDesignVision:
    if not verification.source_uri.strip() or not verification.reviewer.strip():
        raise ValueError("manual verification requires source_uri and reviewer")
    updated = document.model_copy(deep=True)
    rejected = set(verification.rejected_feature_ids)
    accepted = set(verification.accepted_feature_ids)
    kept: list[DesignFeature] = []
    for feature in updated.features:
        if feature.feature_id in rejected:
            continue
        if feature.feature_id in accepted:
            feature.spec_status = "verified_from_spec"
            feature.review_status = verification.review_status
            feature.uncertainty = "low"
            feature.evidence.append(f"verified:{verification.source_uri}")
        kept.append(feature)
    kept.extend(verification.added)
    updated.features = kept
    updated.review_status = verification.review_status
    updated.reviewer = verification.reviewer
    updated.notes = (updated.notes + " " + verification.notes).strip()
    return updated
