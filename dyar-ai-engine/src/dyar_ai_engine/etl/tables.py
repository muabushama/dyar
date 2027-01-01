"""In-memory canonical tables."""

from __future__ import annotations

from dataclasses import dataclass, field

from dyar_ai_engine.schema.canonical import (
    CANONICAL_TABLES,
    BoqCatalogRow,
    ContractedQuantityRow,
    DesignFeatureRow,
    DocumentRow,
    DrawingPageRow,
    ExecutedQuantityRow,
    MaterialRow,
    OpeningRow,
    PaymentCertificateRow,
    PaymentRow,
    PriceHistoryRow,
    ProjectRow,
    ReconciliationRow,
    RoomDimensionRow,
    RoomRow,
    VariationRow,
)


@dataclass
class CanonicalBundle:
    projects: list[ProjectRow] = field(default_factory=list)
    documents: list[DocumentRow] = field(default_factory=list)
    drawing_pages: list[DrawingPageRow] = field(default_factory=list)
    rooms: list[RoomRow] = field(default_factory=list)
    room_dimensions: list[RoomDimensionRow] = field(default_factory=list)
    openings: list[OpeningRow] = field(default_factory=list)
    materials: list[MaterialRow] = field(default_factory=list)
    design_features: list[DesignFeatureRow] = field(default_factory=list)
    boq_catalog: list[BoqCatalogRow] = field(default_factory=list)
    contracted_quantities: list[ContractedQuantityRow] = field(default_factory=list)
    executed_quantities: list[ExecutedQuantityRow] = field(default_factory=list)
    price_history: list[PriceHistoryRow] = field(default_factory=list)
    variations: list[VariationRow] = field(default_factory=list)
    payment_certificates: list[PaymentCertificateRow] = field(default_factory=list)
    payments: list[PaymentRow] = field(default_factory=list)
    reconciliation: list[ReconciliationRow] = field(default_factory=list)
    skipped_holdout_targets: int = 0
    holdout_anon_id: str | None = None
    synthetic: bool = False
    # How repeated quantity titles were read. Decides which etl/ labels may hold these rows.
    repeated_headers: str | None = None

    def counts(self) -> dict[str, int]:
        payload = {name: len(getattr(self, name)) for name in CANONICAL_TABLES}
        payload["reconciliation"] = len(self.reconciliation)
        payload["skipped_holdout_targets"] = self.skipped_holdout_targets
        return payload
