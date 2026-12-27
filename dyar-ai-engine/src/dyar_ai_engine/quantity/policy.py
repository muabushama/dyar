"""Versioned QS rules. Ambiguous DYAR measurement policy stays pending approval."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Approval = Literal["engine_enforced", "pending_owner_engineer"]

POLICY_ID = "dyar-qs-v1"


@dataclass(frozen=True)
class PolicyRule:
    rule_id: str
    title: str
    default: str
    approval: Approval
    why: str


POLICY_RULES: tuple[PolicyRule, ...] = (
    PolicyRule(
        rule_id="Q-DEC-1",
        title="Decimal only; missing is not zero",
        default="Reject IEEE-754 floats. Missing dimensions stay missing.",
        approval="engine_enforced",
        why="AGENTS.md quantity discipline.",
    ),
    PolicyRule(
        rule_id="Q-TRACE-1",
        title="Formula traces required",
        default="Every line has expression, operands, steps, units, source refs.",
        approval="engine_enforced",
        why="Owner Phase 5 requirement.",
    ),
    PolicyRule(
        rule_id="Q-WASTE-1",
        title="Never invent waste percent",
        default=(
            "Purchasing = installed × (1+waste) only when waste is explicit "
            "for that family. Else purchasing is null."
        ),
        approval="engine_enforced",
        why="Owner: do not invent waste %.",
    ),
    PolicyRule(
        rule_id="Q-HIDDEN-1",
        title="Never invent hidden service dimensions",
        default=(
            "Conduits, insulation, membranes without measured length stay "
            "unknown_needs_review."
        ),
        approval="engine_enforced",
        why="Owner: no hidden installs from geometry or renders.",
    ),
    PolicyRule(
        rule_id="Q-VER-1",
        title="Unverified geometry cannot verify takeoff",
        default="verified=false unless geometry_verified and review_status is not unreviewed.",
        approval="engine_enforced",
        why="Quantities must come from verified geometry / features / policy.",
    ),
    PolicyRule(
        rule_id="Q-OPEN-1",
        title="Opening deductions",
        default=(
            "Deduct opening width×height from wall finishes when both dimensions "
            "exist. Missing opening height → net unknown (not deduct 0)."
        ),
        approval="pending_owner_engineer",
        why="Some DYAR BOQs ignore openings below a threshold (e.g. 0.5 m²).",
    ),
    PolicyRule(
        rule_id="Q-SHARE-1",
        title="Shared walls",
        default=(
            "Structure/masonry counted only when count_structure=true. "
            "Finishes counted per room face."
        ),
        approval="pending_owner_engineer",
        why="Party walls may be 50/50, once, or per-face depending on contract.",
    ),
    PolicyRule(
        rule_id="Q-SKIRT-1",
        title="Skirting deductions",
        default="Skirting lm = wall lengths − door widths. Windows are not deducted.",
        approval="pending_owner_engineer",
        why="Door reveals sometimes keep skirting returns.",
    ),
    PolicyRule(
        rule_id="Q-PAINT-1",
        title="Painting includes ceiling?",
        default="Walls only unless a ceiling painting surface is listed.",
        approval="pending_owner_engineer",
        why="Ceilings may be gypsum, paint, or excluded.",
    ),
    PolicyRule(
        rule_id="Q-WP-1",
        title="Waterproofing wet-wall height",
        default="Use explicit wet_height_m only. Do not assume 1.80 m.",
        approval="pending_owner_engineer",
        why="Egyptian wet-area practice often uses 1.80 m; inventing it would fabricate quantity.",
    ),
    PolicyRule(
        rule_id="Q-ROUND-1",
        title="Quantity rounding",
        default="Quantize each line to 0.01 with ROUND_HALF_UP before comparison.",
        approval="pending_owner_engineer",
        why="Some surveyors keep 3 dp for m³.",
    ),
    PolicyRule(
        rule_id="Q-PARTIAL-1",
        title="Partial coverage",
        default=(
            "Multiply area by explicit coverage. Coverage missing → 1.00 for that "
            "surface. Sum of coverages on one surface > 1 is a conflict."
        ),
        approval="pending_owner_engineer",
        why="Overlapping finishes may be layered (allowed) or a data error.",
    ),
    PolicyRule(
        rule_id="Q-ROOF-1",
        title="Roof / outdoor",
        default="kind=roof_outdoor is never added into interior floor rollup.",
        approval="pending_owner_engineer",
        why="Terraces may still use interior floor rates in some contracts.",
    ),
    PolicyRule(
        rule_id="Q-KG-1",
        title="Kilogram conversion",
        default="kg = lm × kg_per_lm only when kg_per_lm is explicit in policy.",
        approval="pending_owner_engineer",
        why="Aluminum section weights vary by profile.",
    ),
    PolicyRule(
        rule_id="Q-HIST-1",
        title="Historical estimates",
        default=(
            "historically_estimated only when policy.historical_factors names "
            "the family. Never infer from old BOQs automatically."
        ),
        approval="pending_owner_engineer",
        why="Historical waste or points-per-room would be a trained prior, not a measurement.",
    ),
    PolicyRule(
        rule_id="Q-LUMP-1",
        title="Lump-sum carpentry / aluminum",
        default=(
            "Lump-sum when surface.lump=true. Do not convert furniture or millwork "
            "to m2 from a render."
        ),
        approval="pending_owner_engineer",
        why="Carpentry is often a lump in DYAR interiors.",
    ),
)


def pending_approval_ids() -> list[str]:
    return [rule.rule_id for rule in POLICY_RULES if rule.approval == "pending_owner_engineer"]
