"""Inference-time features and labels. Forbidden columns never enter X."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Literal

TaskId = Literal["A", "B", "C", "D"]
SplitLabel = Literal["development", "holdout"]

ALLOWED_FEATURES: tuple[str, ...] = (
    "indoor_area_m2",
    "outdoor_area_m2",
    "room_count",
    "indoor_room_count",
    "outdoor_room_count",
    "wall_length_m",
    "wall_count",
    "opening_count",
    "door_count",
    "window_count",
    "ceiling_area_m2",
    "design_tile",
    "design_paint",
    "design_gypsum",
    "design_wood",
    "scope_paint",
    "scope_tile",
    "scope_gypsum",
    "scope_electrical",
    "scope_plumbing",
    "scope_carpentry",
    "storeys",
    "year_index",
    "has_terrace",
    "family_code",
)

FORBIDDEN_FEATURES: frozenset[str] = frozenset(
    {
        "executed_qty",
        "executed_quantity",
        "actual_qty",
        "actual_quantity",
        "actual_payment",
        "payments",
        "paid",
        "payment_amount",
        "final_cost",
        "final_value",
        "final_project_value",
        "future_price",
        "future_rate",
        "future_selling_rate",
    }
)

FAMILIES: tuple[str, ...] = (
    "paint",
    "tile",
    "gypsum",
    "electrical",
    "plumbing",
    "carpentry",
)

COMPLEXITY: tuple[str, ...] = (
    "historical_median",
    "qty_per_area",
    "engineering_only",
    "similar_project_nn",
    "ridge",
    "regularized_rf",
    "catboost",
)

SEED = 7
MIN_ITEM_PROJECTS = 4
MIN_CATBOOST_PROJECTS = 20
MIN_CATBOOST_ROWS = 200
F1_MARGIN = Decimal("0.02")
WAPE_MARGIN = Decimal("0.02")


@dataclass(frozen=True)
class FeatureRow:
    project_id: str
    split: SplitLabel
    row_id: str
    family: str
    indoor_area_m2: Decimal
    outdoor_area_m2: Decimal
    room_count: int
    indoor_room_count: int
    outdoor_room_count: int
    wall_length_m: Decimal
    wall_count: int
    opening_count: int
    door_count: int
    window_count: int
    ceiling_area_m2: Decimal
    design_tile: int
    design_paint: int
    design_gypsum: int
    design_wood: int
    scope_paint: int
    scope_tile: int
    scope_gypsum: int
    scope_electrical: int
    scope_plumbing: int
    scope_carpentry: int
    storeys: int
    year_index: int
    has_terrace: int
    family_code: int
    present: int | None = None
    quantity: Decimal | None = None
    deviation: Decimal | None = None
    project_value: Decimal | None = None
    scoring_unit_rate: Decimal | None = None
    paired: bool = False
    marker: str = "SYNTHETIC"

    def features(self) -> dict[str, Decimal | int]:
        return {
            "indoor_area_m2": self.indoor_area_m2,
            "outdoor_area_m2": self.outdoor_area_m2,
            "room_count": self.room_count,
            "indoor_room_count": self.indoor_room_count,
            "outdoor_room_count": self.outdoor_room_count,
            "wall_length_m": self.wall_length_m,
            "wall_count": self.wall_count,
            "opening_count": self.opening_count,
            "door_count": self.door_count,
            "window_count": self.window_count,
            "ceiling_area_m2": self.ceiling_area_m2,
            "design_tile": self.design_tile,
            "design_paint": self.design_paint,
            "design_gypsum": self.design_gypsum,
            "design_wood": self.design_wood,
            "scope_paint": self.scope_paint,
            "scope_tile": self.scope_tile,
            "scope_gypsum": self.scope_gypsum,
            "scope_electrical": self.scope_electrical,
            "scope_plumbing": self.scope_plumbing,
            "scope_carpentry": self.scope_carpentry,
            "storeys": self.storeys,
            "year_index": self.year_index,
            "has_terrace": self.has_terrace,
            "family_code": self.family_code,
        }


@dataclass
class EstimatorScore:
    name: str
    precision: Decimal | None = None
    recall: Decimal | None = None
    f1: Decimal | None = None
    mae: Decimal | None = None
    rmse: Decimal | None = None
    wape: Decimal | None = None
    line_financial_wape: Decimal | None = None
    project_cost_wape: Decimal | None = None
    worst_project_wape: Decimal | None = None
    unresolved: Decimal | None = None
    n_scored: int = 0


@dataclass
class TaskOutcome:
    task: TaskId
    n_projects: int
    n_rows: int
    scores: list[EstimatorScore] = field(default_factory=list)
    selected: str = "historical_median"
    catboost_used: bool = False
    catboost_skip_reason: str = ""
    item_specific: bool = False
    independent_real_projects: bool = False
