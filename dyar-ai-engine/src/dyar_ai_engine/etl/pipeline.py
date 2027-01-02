"""Phase 1 ETL pipeline. Holdout locked first; target workbooks stay sealed."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.pipeline import run_audit
from dyar_ai_engine.etl.extract import extract_documents, extract_projects, extract_workbooks
from dyar_ai_engine.etl.fold import FoldTokenVocabulary
from dyar_ai_engine.etl.headers import repeated_header_policy
from dyar_ai_engine.etl.io import output_versions, write_bundle
from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.etl.validate import reconcile, validation_issues


@dataclass
class EtlResult:
    bundle: CanonicalBundle
    written: dict[str, str]
    issues: list[str]
    fold_vocab_size: int
    holdout_targets_unused: bool

    @property
    def counts(self) -> dict[str, int]:
        return self.bundle.counts()


def run_etl(
    *,
    data_root: Path,
    artifact_root: Path,
    synthetic: bool = False,
    tree_root: Path | None = None,
) -> EtlResult:
    audit = run_audit(
        data_root=data_root,
        artifact_root=artifact_root,
        synthetic=synthetic,
        tree_root=tree_root,
    )
    guard = HoldoutGuard(audit.projects)
    bundle = CanonicalBundle(
        holdout_anon_id=audit.holdout_anon_id,
        synthetic=synthetic or audit.synthetic,
    )
    *_, version = versions = output_versions(repeated_header_policy())
    extract_projects(audit.projects, bundle)
    extract_documents(audit.projects, bundle)
    extract_workbooks(audit.projects, bundle, guard)
    if not (synthetic or audit.synthetic):
        from dyar_ai_engine.etl.formula_audit import audit_formulas

        audit_formulas(audit.projects, guard, artifact_root, version=version)
    reconcile(bundle)
    issues = validation_issues(bundle)
    texts: dict[str, list[str]] = {}
    for row in bundle.contracted_quantities:
        if row.split != "development":
            continue
        texts.setdefault(row.anon_id, []).append(row.catalog_key)
    vocab = FoldTokenVocabulary(min_df=1)
    vocab.fit(texts, holdout_id=bundle.holdout_anon_id)
    written = write_bundle(bundle, artifact_root)
    from dyar_ai_engine.etl.finance_stats import write_certificate_independence

    written.update(write_certificate_independence(bundle, artifact_root, version=version))
    if not synthetic:
        from dyar_ai_engine.etl.templates import write_owner_templates

        written.update(
            write_owner_templates(
                records=audit.projects,
                bundle=bundle,
                artifact_root=artifact_root,
            )
        )
    holdout_unused = bundle.holdout_anon_id is not None and not any(
        "holdout target" in item for item in issues
    )
    private = artifact_root / "etl" / versions[0] / "validation-issues.json"
    private.write_text(
        json.dumps(
            {
                "issues": issues,
                "fold_fitted_projects": sorted(vocab.fitted_project_ids),
                "holdout_anon_id": bundle.holdout_anon_id,
                "holdout_targets_unused": holdout_unused,
                "blocked_reads": guard.blocked_reads,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    written["validation-issues.json"] = str(private)
    return EtlResult(
        bundle=bundle,
        written=written,
        issues=issues,
        fold_vocab_size=len(vocab.vocabulary),
        holdout_targets_unused=holdout_unused,
    )
