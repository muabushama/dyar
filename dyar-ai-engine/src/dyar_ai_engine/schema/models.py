"""Phase 0A local schema. Not the ERP database. No silent product invention."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.parts import ENGINE_PARTS
from dyar_ai_engine.provenance import ObservationKind, Provenance


class DocumentRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: str
    original_name: str
    mime_type: str
    sha256: str | None = None
    source_uri: str


class CatalogItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str
    description: str
    unit: str
    # Catalog has no selling/purchase price. Prices live on versioned quotes later.
    match_status: Literal["matched", "unmatched", "synthetic"] = "unmatched"


class BoqLineDraft(BaseModel):
    """AI quantity draft. Never an approved commercial line."""

    model_config = ConfigDict(extra="forbid")

    line_id: str
    project_code: str
    room: str
    description: str
    unit: str
    quantity: Decimal | None
    product_sku: str | None = None
    measurement_basis: str
    provenance: Provenance
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @property
    def observation_kind(self) -> ObservationKind:
        return self.provenance.kind


class EngineRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str
    part: str
    status: Literal["planned", "blocked", "succeeded", "failed"]
    started_at: datetime | None = None
    finished_at: datetime | None = None
    error_summary: str | None = None

    def model_post_init(self, __context: object) -> None:
        if self.part not in ENGINE_PARTS:
            raise ValueError(f"Unknown engine part {self.part!r}")
