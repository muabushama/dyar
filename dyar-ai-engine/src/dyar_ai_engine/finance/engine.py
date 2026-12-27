"""Run the financial engine on structured JSON. Never evaluates Excel formulas."""

from __future__ import annotations

import json
from dataclasses import dataclass
from importlib import resources
from pathlib import Path

from dyar_ai_engine.finance.certificate import compute_certificate
from dyar_ai_engine.finance.errors import IncompleteRecordError
from dyar_ai_engine.finance.results import CertificateResult
from dyar_ai_engine.finance.types import FinanceCertificate

GOLDEN_PACKAGE = "dyar_ai_engine.finance.goldens"
SYNTHETIC_GOLDENS = (
    "complete.json",
    "incomplete.json",
    "accountant_reviewed.json",
    "mismatch.json",
)


@dataclass
class GoldenRun:
    name: str
    result: CertificateResult


def load_certificate(path: Path) -> FinanceCertificate:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return FinanceCertificate.model_validate(payload)


def load_packaged_golden(name: str) -> FinanceCertificate:
    data = resources.files(GOLDEN_PACKAGE).joinpath(name).read_text(encoding="utf-8")
    cert = FinanceCertificate.model_validate(json.loads(data))
    if cert.marker != "SYNTHETIC":
        raise IncompleteRecordError("packaged goldens must be labelled SYNTHETIC")
    return cert


def run_certificate(cert: FinanceCertificate) -> CertificateResult:
    return compute_certificate(cert)


def assert_not_verified_if_incomplete(result: CertificateResult) -> None:
    if result.incomplete_ids and result.verified:
        raise IncompleteRecordError("incomplete records cannot be marked verified")
    if result.mismatches and result.verified:
        raise IncompleteRecordError("mismatched records cannot be marked verified")


def run_synthetic_goldens() -> list[GoldenRun]:
    runs: list[GoldenRun] = []
    for name in SYNTHETIC_GOLDENS:
        result = run_certificate(load_packaged_golden(name))
        assert_not_verified_if_incomplete(result)
        runs.append(GoldenRun(name=name, result=result))
    return runs


def write_traces(result: CertificateResult, artifact_root: Path) -> Path:
    directory = artifact_root / "finance" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{result.certificate_id}-traces.json"
    payload = {
        "certificate_id": result.certificate_id,
        "verified": result.verified,
        "incomplete_ids": result.incomplete_ids,
        "mismatch_count": len(result.mismatches),
        "pending_approvals": result.pending_approvals,
        "synthetic": result.synthetic,
        "traces": [trace.model_dump() for trace in result.traces],
    }
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path
