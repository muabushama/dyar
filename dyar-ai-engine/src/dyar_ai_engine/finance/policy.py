"""Documented defaults. Ambiguous company rules stay pending approval."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Approval = Literal["engine_enforced", "pending_owner_accountant"]


@dataclass(frozen=True)
class PolicyRule:
    rule_id: str
    title: str
    default: str
    approval: Approval
    why: str


POLICY_ID = "dyar-finance-v1"

POLICY_RULES: tuple[PolicyRule, ...] = (
    PolicyRule(
        rule_id="R-DEC-1",
        title="Decimal only; missing is not zero",
        default="Reject IEEE-754 floats. Empty/missing amounts stay missing.",
        approval="engine_enforced",
        why="AGENTS.md money discipline.",
    ),
    PolicyRule(
        rule_id="R-TRACE-1",
        title="Traces required",
        default="Every computed amount has a calculation trace.",
        approval="engine_enforced",
        why="Owner Phase 2 requirement.",
    ),
    PolicyRule(
        rule_id="R-VER-1",
        title="Incomplete records cannot be verified",
        default="verified=False whenever any contributing input is missing.",
        approval="engine_enforced",
        why="Owner Phase 2 requirement.",
    ),
    PolicyRule(
        rule_id="R-XLS-1",
        title="No Excel formula evaluation",
        default="openpyxl is never used as a calculator. Cached Excel values are not truth.",
        approval="engine_enforced",
        why="Historical formulas are untrusted.",
    ),
    PolicyRule(
        rule_id="R-DUP-1",
        title="No double counting",
        default="Duplicate ids or overlapping supervision fees error.",
        approval="engine_enforced",
        why="Incorrect cumulatives are worse than a blocked result.",
    ),
    PolicyRule(
        rule_id="R-ROUND-1",
        title="When and how to round money",
        default="Quantize each line/adjustment to 0.01 with ROUND_HALF_UP, then sum.",
        approval="pending_owner_accountant",
        why="Some sheets round only the grand total; some use banker rounding.",
    ),
    PolicyRule(
        rule_id="R-SCOPE-1",
        title="This-period vs cumulative certificate",
        default="quantity_scope=this_period. Previous nets are not subtracted.",
        approval="pending_owner_accountant",
        why="Egyptian مستخلص workbooks mix period and cumulative layouts.",
    ),
    PolicyRule(
        rule_id="R-FEE-1",
        title="Supervision fee base",
        default="percentage × executed_this_period (before certificate-level discount).",
        approval="pending_owner_accountant",
        why="Base may be net-of-discount, contracted, or cumulative executed.",
    ),
    PolicyRule(
        rule_id="R-SPLIT-1",
        title="Supply + install when both split and composite rates exist",
        default="Use supply_rate + install_rate; ignore composite unit_rate.",
        approval="pending_owner_accountant",
        why="Composite may already include both components.",
    ),
    PolicyRule(
        rule_id="R-LUMP-1",
        title="Lump-sum quantity",
        default="Use lump_amount. Qty other than 1 or missing blocks the line.",
        approval="pending_owner_accountant",
        why="Some BOQs store lump sums with qty of the item count.",
    ),
    PolicyRule(
        rule_id="R-DISC-1",
        title="Certificate discount stacking",
        default="Amount (or % of executed_this_period) after line discounts.",
        approval="pending_owner_accountant",
        why="Discount may apply to gross including extras, or be a separate rebate.",
    ),
    PolicyRule(
        rule_id="R-CUM-1",
        title="Cumulative quantities",
        default="this_period_qty = cumulative_qty - previous_qty; else incomplete.",
        approval="pending_owner_accountant",
        why="Using cumulative qty as this period double-counts prior certificates.",
    ),
    PolicyRule(
        rule_id="R-NEG-1",
        title="Negative remaining balance",
        default="Allow remaining < 0 and flag overpayment. Do not clamp to zero.",
        approval="pending_owner_accountant",
        why="May be an error, an advance, or a retained overpay.",
    ),
    PolicyRule(
        rule_id="R-TAX-1",
        title="VAT, retention, stamp duty",
        default="Not computed. Do not infer tax or retention from historical totals.",
        approval="pending_owner_accountant",
        why="Not specified in the Phase 2 list; inventing them would silently change balances.",
    ),
    PolicyRule(
        rule_id="R-VAR-1",
        title="Unapproved variations",
        default="Unapproved extras are excluded from net; record stays unverified.",
        approval="pending_owner_accountant",
        why="Some sites include draft extras in certificates before signature.",
    ),
)


def pending_approval_ids() -> list[str]:
    return [rule.rule_id for rule in POLICY_RULES if rule.approval == "pending_owner_accountant"]


def pending_approval_titles() -> list[str]:
    return [
        f"{rule.rule_id}: {rule.title}"
        for rule in POLICY_RULES
        if rule.approval == "pending_owner_accountant"
    ]
