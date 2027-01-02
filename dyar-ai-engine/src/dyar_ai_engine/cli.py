"""CLI for the isolated AI engine (Phase 0B Drive ingest)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path

from dyar_ai_engine.config import PLACEHOLDER_KEYS, load_settings
from dyar_ai_engine.constants import DEVICE_DEFAULT, OWNER_SETUP_STEPS, PHASE, __version__
from dyar_ai_engine.drive.auth import credentials_status
from dyar_ai_engine.drive.errors import (
    DriveCredentialsMissingError,
    DriveGdownForbiddenError,
    DrivePermissionDeniedError,
)
from dyar_ai_engine.drive.gdown_fallback import assert_gdown_authorized
from dyar_ai_engine.drive.sealed import HoldoutLockError
from dyar_ai_engine.drive.sync import sync_dataset
from dyar_ai_engine.fixtures import write_workspace_fixtures
from dyar_ai_engine.parts import ENGINE_PARTS
from dyar_ai_engine.pdf import PdfBackendError, load_pdf_backend


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="dyar-ai",
        description="DYAR AI Engine CLI. Isolated from the ERP.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("version", help="Print package version and phase")
    sub.add_parser("doctor", help="Check Python, device, PDF backend, and Drive secrets")
    sub.add_parser("status", help="Print phase and engine parts")
    sub.add_parser("parts", help="List the twelve hybrid engine parts")

    fixtures = sub.add_parser("fixtures", help="Write synthetic fixtures only")
    fixtures.add_argument(
        "--out",
        type=Path,
        default=Path("artifacts/synthetic"),
        help="Output directory (gitignored by default)",
    )

    discover = sub.add_parser(
        "discover",
        help="Recursively list the Drive folder; write a private manifest; no download",
    )
    discover.add_argument("--folder-id", default="", help="Override DYAR_DRIVE_FOLDER_ID")

    sync = sub.add_parser(
        "sync",
        help="Validated read-only Drive sync into DYAR_DATA_ROOT",
    )
    sync.add_argument("--folder-id", default="", help="Override DYAR_DRIVE_FOLDER_ID")
    sync.add_argument(
        "--discover-only",
        action="store_true",
        help="Write discovery manifest without downloading files",
    )
    sync.add_argument(
        "--development-only",
        action="store_true",
        help="Leave out the locked project completely; needs its lock file or --locked-id",
    )
    sync.add_argument("--locked-id", default="", help="Anonymous id of the locked project")

    ingest = sub.add_parser("ingest", help="Alias for sync (Drive read-only)")
    ingest.add_argument("--drive", action="store_true", help="Run Drive sync")
    ingest.add_argument(
        "--discover-only",
        action="store_true",
        help="Discovery only (no download)",
    )
    ingest.add_argument(
        "--gdown-public",
        action="store_true",
        help="Refuse unless a public/anonymized folder is explicitly authorized",
    )
    ingest.add_argument("--folder-id", default="")

    audit = sub.add_parser("audit", help="Historical dataset audit (holdout locked first)")
    audit.add_argument(
        "--synthetic",
        action="store_true",
        help="Audit the synthetic corpus (no real Drive files)",
    )
    audit.add_argument("--tree", type=Path, default=None, help="Local dataset tree")

    etl = sub.add_parser("etl", help="Phase 1 canonical ETL (holdout targets sealed)")
    etl.add_argument(
        "--synthetic",
        action="store_true",
        help="Run audit+ETL on the synthetic corpus",
    )
    etl.add_argument("--tree", type=Path, default=None, help="Local dataset tree")

    finance = sub.add_parser(
        "finance",
        help="Phase 2 deterministic financial engine (no Excel formula eval)",
    )
    finance.add_argument(
        "--synthetic",
        action="store_true",
        help="Run packaged SYNTHETIC goldens",
    )
    finance.add_argument(
        "--golden",
        type=Path,
        default=None,
        help="Path to a SYNTHETIC certificate JSON (never company books)",
    )

    drawings = sub.add_parser(
        "drawings",
        help="Phase 3 2D vector drawing extraction (no invented dimensions)",
    )
    drawings.add_argument(
        "--synthetic",
        action="store_true",
        help="Extract the SYNTHETIC vector drawing fixture",
    )
    drawings.add_argument(
        "--pdf",
        type=Path,
        default=None,
        help="Local PDF (overlays stay private)",
    )

    vision = sub.add_parser(
        "vision",
        help="Phase 4 interior design vision (local CPU, no remote APIs)",
    )
    vision.add_argument(
        "--synthetic",
        action="store_true",
        help="Analyze the SYNTHETIC 3D render PDF fixture",
    )
    vision.add_argument(
        "--pdf",
        type=Path,
        default=None,
        help="Local render PDF (images stay under artifact root)",
    )

    quantities = sub.add_parser(
        "quantities",
        help="Phase 5 engineering quantity surveying (no invented waste)",
    )
    quantities.add_argument(
        "--synthetic",
        action="store_true",
        help="Run the SYNTHETIC engineer-reviewed takeoff golden",
    )

    pricing = sub.add_parser(
        "pricing",
        help="Phase 6 independent pricing engine (no invented market rates)",
    )
    pricing.add_argument(
        "--synthetic",
        action="store_true",
        help="Quote the SYNTHETIC price book (never a confidential book)",
    )

    train = sub.add_parser(
        "train",
        help="Phase 7 CPU training (LOPO on development projects; holdout locked)",
    )
    train.add_argument(
        "--synthetic",
        action="store_true",
        help="Train on the SYNTHETIC nine-project corpus (not real DYAR jobs)",
    )

    predict = sub.add_parser(
        "predict",
        help="MVP estimation from inference documents (no certificate input)",
    )
    predict.add_argument("--drawing", type=Path, default=None)
    predict.add_argument("--design", type=Path, default=None)
    predict.add_argument("--info", type=Path, default=None)
    predict.add_argument("--price-book", type=Path, default=None)
    predict.add_argument("--out", type=Path, default=None)
    predict.add_argument(
        "--pipeline",
        default="v1sel_median",
        choices=(
            "v1",
            "v1sel_v2qty",
            "v1sel_median",
            "v1sel_v2qty_opencv",
            "v1sel_v2qty_semantic",
            "v1sel_v2qty_canonical",
            "v2",
            "v3",
            "baseline",
        ),
        help="Item/quantity strategy (default v1sel_median: V1 items + median quantities)",
    )

    sub.add_parser(
        "mvp-experiment",
        help="Leave-one-development-project prediction; holdout stays sealed",
    )
    sub.add_parser(
        "mvp-evaluate",
        help="Phase 7A.1 LOPO strategies A–D; holdout stays sealed",
    )
    semantic = sub.add_parser(
        "vision-semantic",
        help="Local open-weight vision on development renders (no remote API)",
    )
    semantic.add_argument("--pilot", action="store_true", help="Five renders only")
    sub.add_parser(
        "vision-compare",
        help="LOPO: default vs OpenCV vs semantic vision; holdout stays sealed",
    )
    ext = sub.add_parser(
        "external-ingest",
        help="Normalize licensed external catalogs (no DYAR replacement)",
    )
    ext.add_argument("--external-root", type=Path, default=None)
    sub.add_parser(
        "external-evaluate",
        help="Measure external taxonomy on DYAR development LOPO; holdout sealed",
    )
    acquire = sub.add_parser(
        "acquire-global",
        help="Download licensed engineering datasets and extract Egyptian prices",
    )
    acquire.add_argument("--raw-root", type=Path, default=None)
    acquire.add_argument("--skip-download", action="store_true")
    egypt = sub.add_parser(
        "egypt-prices",
        help="Build the versioned EGP price book from CAPMAS and DYAR history",
    )
    egypt.add_argument("--capmas", type=Path, default=None)
    eval_letters = sub.add_parser(
        "eval-letters",
        help="Report frozen eval-2 experiments A-F vs the measured baseline",
    )
    eval_letters.add_argument("--prior", type=Path, default=None)
    estimate = sub.add_parser(
        "estimate",
        help="Standalone estimation run with private folder, corrections and Excel files",
    )
    estimate.add_argument("--info", type=Path, action="append", default=[])
    estimate.add_argument("--drawing", type=Path, action="append", default=[])
    estimate.add_argument("--design", type=Path, action="append", default=[])
    estimate.add_argument("--spec", type=Path, action="append", default=[])
    estimate.add_argument("--price-book", type=Path, default=None)
    estimate.add_argument("--project-name", default="مشروع جديد")
    estimate.add_argument("--exclude-project", default=None)
    estimate.add_argument("--visual", action="store_true")
    estimate.add_argument("--strategy-config", type=Path, default=None)
    app = sub.add_parser("app", help="Arabic estimator on loopback only")
    app.add_argument("--port", type=int, default=8501)
    prepare = sub.add_parser(
        "vision-prepare",
        help="Fill the local vision cache for one design PDF",
    )
    prepare.add_argument("--design", type=Path, required=True)
    analyze = sub.add_parser(
        "vision-analyze",
        help="CPU SmolVLM2 analysis of designs in an estimate run; cache-first",
    )
    analyze.add_argument("--run-id", required=True)
    measure = sub.add_parser(
        "measurements-apply",
        help="Apply engineer measurements JSON to an estimate run",
    )
    measure.add_argument("--run-id", required=True)
    measure.add_argument("--file", type=Path, required=True)
    dataset_add = sub.add_parser(
        "dataset-add",
        help="Archive one completed project; never retrains",
    )
    dataset_add.add_argument("--name", required=True)
    dataset_add.add_argument("--info", type=Path, action="append", default=[])
    dataset_add.add_argument("--drawing", type=Path, action="append", default=[])
    dataset_add.add_argument("--design", type=Path, action="append", default=[])
    dataset_add.add_argument("--spec", type=Path, action="append", default=[])
    dataset_add.add_argument("--boq", type=Path, action="append", default=[])
    dataset_add.add_argument("--executed", type=Path, action="append", default=[])
    dataset_add.add_argument("--certificate", type=Path, action="append", default=[])
    dataset_add.add_argument("--prices", type=Path, action="append", default=[])
    dataset_approve = sub.add_parser(
        "dataset-approve-labels",
        help="Explicitly approve archived labels for later training",
    )
    dataset_approve.add_argument("--project-id", required=True)
    dataset_approve.add_argument("--reason", required=True)
    canon = sub.add_parser(
        "canonical-export",
        help="Export the 51 high-impact mapping candidates as private Excel",
    )
    canon.add_argument("--run-id", default=None)
    canon_imp = sub.add_parser(
        "canonical-import",
        help="Import owner decisions; never auto-approves",
    )
    canon_imp.add_argument("workbook", type=Path)
    return parser


def cmd_version() -> int:
    print(f"dyar-ai-engine {__version__} phase={PHASE} device={DEVICE_DEFAULT}")
    return 0


def cmd_doctor() -> int:
    settings = load_settings()
    python_ok = sys.version_info[:2] == (3, 12)
    try:
        backend = load_pdf_backend(settings)
        pdf_status = backend.name
        pdf_ok = True
    except PdfBackendError as exc:
        pdf_status = str(exc)
        pdf_ok = False
    drive = credentials_status(settings)
    report = {
        "phase": PHASE,
        "python": sys.version.split()[0],
        "python_3_12": python_ok,
        "device": settings.device,
        "pdf_backend": pdf_status,
        "drive_ingest_ready": drive["drive_ingest_ready"],
        "drive_credentials_present": drive["service_account_json_present"],
        "oauth_scope": drive["oauth_scope"],
        "placeholder_keys": list(PLACEHOLDER_KEYS),
        "training": False,
    }
    print(json.dumps(report, indent=2))
    return 0 if python_ok and pdf_ok and settings.device == "cpu" else 1


def cmd_status() -> int:
    settings = load_settings()
    drive = credentials_status(settings)
    payload = {
        "phase": PHASE,
        "version": __version__,
        "parts": list(ENGINE_PARTS),
        "drive_ingest_ready": drive["drive_ingest_ready"],
        "training": False,
        "erp_integration": False,
    }
    print(json.dumps(payload, indent=2))
    return 0


def cmd_parts() -> int:
    for index, name in enumerate(ENGINE_PARTS, start=1):
        print(f"{index:02d}  {name}")
    return 0


def cmd_fixtures(out: Path) -> int:
    written = write_workspace_fixtures(out)
    print(json.dumps({"marker": "SYNTHETIC", "written": written}, indent=2))
    return 0


def _run_sync(
    *, folder_id: str, download: bool, development_only: bool = False, locked_id: str = ""
) -> int:
    settings = load_settings()
    if folder_id:
        settings = settings.model_copy(update={"drive_folder_id": folder_id})
    try:
        result = sync_dataset(
            settings,
            download=download,
            # Every CLI download must know which project is locked.
            development_only=development_only or download,
            locked_id=locked_id or None,
        )
    except HoldoutLockError as exc:
        print(str(exc), file=sys.stderr)
        return 5
    except DriveCredentialsMissingError as exc:
        print(str(exc), file=sys.stderr)
        return 3
    except DrivePermissionDeniedError as exc:
        print(str(exc), file=sys.stderr)
        return 4
    payload = {
        "folder_id_present": bool(settings.drive_folder_id),
        "download": download,
        "development_only": development_only,
        "failed": result.failed,
        "counts": result.counts,
        "manifest": result.manifest_paths,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 1 if result.failed else 0


def cmd_discover(*, folder_id: str) -> int:
    return _run_sync(folder_id=folder_id, download=False)


def cmd_sync(
    *, folder_id: str, discover_only: bool, development_only: bool, locked_id: str = ""
) -> int:
    return _run_sync(
        folder_id=folder_id,
        download=not discover_only,
        development_only=development_only,
        locked_id=locked_id,
    )


def cmd_audit(*, synthetic: bool, tree: Path | None) -> int:
    from dyar_ai_engine.audit.errors import AuditBlockedError
    from dyar_ai_engine.audit.pipeline import run_audit
    from dyar_ai_engine.drive.sync import dataset_tree_root

    settings = load_settings()
    data_root = Path(settings.data_root) if settings.data_root else Path("data")
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    tree_root = tree
    if tree_root is None and not synthetic and settings.drive_folder_id and settings.data_root:
        tree_root = dataset_tree_root(Path(settings.data_root), settings.drive_folder_id)
    try:
        result = run_audit(
            data_root=data_root,
            artifact_root=artifact_root,
            synthetic=synthetic,
            tree_root=tree_root,
        )
    except AuditBlockedError as exc:
        print(str(exc), file=sys.stderr)
        print(OWNER_SETUP_STEPS, file=sys.stderr)
        return 3
    payload = {
        "synthetic": result.synthetic,
        "holdout_locked": bool(result.holdout_anon_id),
        "target_values_used_for_split": False,
        "originals_unmodified": result.originals_unmodified,
        "counts": result.counts,
        "issue_counts": result.issue_counts,
        "private_report": result.private_report_path,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0


def cmd_etl(*, synthetic: bool, tree: Path | None) -> int:
    from dyar_ai_engine.audit.errors import AuditBlockedError
    from dyar_ai_engine.drive.sync import dataset_tree_root
    from dyar_ai_engine.etl.pipeline import run_etl

    settings = load_settings()
    data_root = Path(settings.data_root) if settings.data_root else Path("data")
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    tree_root = tree
    if tree_root is None and not synthetic and settings.drive_folder_id and settings.data_root:
        tree_root = dataset_tree_root(Path(settings.data_root), settings.drive_folder_id)
    try:
        result = run_etl(
            data_root=data_root,
            artifact_root=artifact_root,
            synthetic=synthetic,
            tree_root=tree_root,
        )
    except AuditBlockedError as exc:
        print(str(exc), file=sys.stderr)
        print(OWNER_SETUP_STEPS, file=sys.stderr)
        return 3
    payload = {
        "synthetic": result.bundle.synthetic,
        "holdout_targets_unused": result.holdout_targets_unused,
        "training": False,
        "counts": result.counts,
        "issue_count": len(result.issues),
        "written": sorted(result.written),
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if result.holdout_targets_unused else 1


def cmd_finance(*, synthetic: bool, golden: Path | None) -> int:
    from dyar_ai_engine.finance.engine import (
        load_certificate,
        run_certificate,
        run_synthetic_goldens,
        write_traces,
    )
    from dyar_ai_engine.finance.errors import DoubleCountError, FinanceError, IncompleteRecordError
    from dyar_ai_engine.finance.policy import pending_approval_titles

    settings = load_settings()
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    try:
        if synthetic:
            runs = run_synthetic_goldens()
            summaries = {
                run.name: {
                    "certificate_id": run.result.certificate_id,
                    "verified": run.result.verified,
                    "incomplete_count": len(run.result.incomplete_ids),
                    "mismatch_count": len(run.result.mismatches),
                    "has_traces": all(bool(line.trace.expression) for line in run.result.lines),
                }
                for run in runs
            }
            for run in runs:
                write_traces(run.result, artifact_root)
            payload = {
                "synthetic": True,
                "excel_formula_eval": False,
                "training": False,
                "goldens": summaries,
                "pending_approvals": pending_approval_titles(),
            }
            print(json.dumps(payload, indent=2, ensure_ascii=False))
            expected_verified = {"complete.json", "accountant_reviewed.json"}
            ok = all(
                (name in expected_verified) == bool(item["verified"])
                for name, item in summaries.items()
            )
            return 0 if ok else 1
        if golden is None:
            print("Pass --synthetic or --golden PATH", file=sys.stderr)
            return 2
        cert = load_certificate(golden)
        result = run_certificate(cert)
        write_traces(result, artifact_root)
        payload = {
            "synthetic": result.synthetic,
            "certificate_id": result.certificate_id,
            "verified": result.verified,
            "incomplete_count": len(result.incomplete_ids),
            "mismatch_count": len(result.mismatches),
            "overpayment": result.overpayment,
            "excel_formula_eval": False,
            "training": False,
            "pending_approvals": result.pending_approvals,
        }
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0 if result.internally_consistent or result.incomplete_ids else 1
    except (IncompleteRecordError, DoubleCountError, FinanceError) as exc:
        print(str(exc), file=sys.stderr)
        return 1


def cmd_drawings(*, synthetic: bool, pdf: Path | None) -> int:
    from dyar_ai_engine.drawing.engine import extract_drawing, extract_synthetic_drawings

    settings = load_settings()
    data_root = Path(settings.data_root) if settings.data_root else Path("data")
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    if synthetic:
        run = extract_synthetic_drawings(artifact_root, data_root)
        drawing = run.drawing
    elif pdf is not None:
        drawing = extract_drawing(
            pdf,
            drawing_id=pdf.stem,
            artifact_root=artifact_root,
            marker="UNREVIEWED",
            review_status="unreviewed",
        )
    else:
        print("Pass --synthetic or --pdf PATH", file=sys.stderr)
        return 2
    payload = {
        "synthetic": drawing.marker == "SYNTHETIC",
        "drawing_id": drawing.drawing_id,
        "extraction_mode": drawing.extraction_mode,
        "pdf_backend": drawing.pdf_backend,
        "pymupdf_default": False,
        "page_count": len(drawing.page_classes),
        "room_count": len(drawing.rooms),
        "symbol_count": len(drawing.symbols),
        "conflict_count": len(drawing.conflicts),
        "incomplete_count": len(drawing.incomplete),
        "verified": drawing.verified,
        "overlay_written": bool(drawing.overlay_path),
        "training": False,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if drawing.extraction_mode == "vector" else 1


def cmd_vision(*, synthetic: bool, pdf: Path | None) -> int:
    from dyar_ai_engine.vision.engine import analyze_render, analyze_synthetic_renders

    settings = load_settings()
    data_root = Path(settings.data_root) if settings.data_root else Path("data")
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    if synthetic:
        run = analyze_synthetic_renders(artifact_root, data_root)
        document = run.document
    elif pdf is not None:
        document = analyze_render(
            pdf,
            document_id=pdf.stem,
            artifact_root=artifact_root,
            marker="UNREVIEWED",
            review_status="unreviewed",
        )
    else:
        print("Pass --synthetic or --pdf PATH", file=sys.stderr)
        return 2
    metrics = document.metrics
    payload = {
        "synthetic": document.marker == "SYNTHETIC",
        "document_id": document.document_id,
        "pdf_backend": document.pdf_backend,
        "renderer": document.renderer,
        "remote_api": document.remote_api,
        "training": document.training,
        "view_count": len(document.views),
        "room_count": len(document.rooms),
        "feature_count": len(document.features),
        "duplicates_merged": document.duplicates_merged,
        "precision": None if metrics is None else metrics.precision,
        "recall": None if metrics is None else metrics.recall,
        "verified": document.verified,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if not document.remote_api else 1


def cmd_quantities(*, synthetic: bool) -> int:
    from dyar_ai_engine.quantity.engine import run_synthetic_takeoff, write_result

    if not synthetic:
        print("Pass --synthetic", file=sys.stderr)
        return 2
    settings = load_settings()
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    run = run_synthetic_takeoff()
    write_result(run.result, artifact_root)
    payload = {
        "synthetic": run.result.synthetic,
        "takeoff_id": run.result.takeoff_id,
        "policy_id": run.result.policy_id,
        "geometry_verified": run.result.geometry_verified,
        "line_count": len(run.result.lines),
        "incomplete_count": len(run.result.incomplete_ids),
        "mismatch_count": len(run.result.mismatches),
        "pending_approval_count": len(run.result.pending_approvals),
        "verified": run.result.verified,
        "training": False,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if run.result.verified else 1


def cmd_pricing(*, synthetic: bool) -> int:
    from dyar_ai_engine.pricing.engine import run_synthetic_pricing, write_counts

    if not synthetic:
        print("Pass --synthetic", file=sys.stderr)
        return 2
    settings = load_settings()
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    run = run_synthetic_pricing(artifact_root)
    write_counts(run, artifact_root)
    payload = {
        "synthetic": True,
        "exact": run.exact,
        "equivalent": run.equivalent,
        "historical": run.historical,
        "unknown": run.unknown,
        "stale": run.stale,
        "invented_market": False,
        "training": False,
        "holdout_prices_used": False,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if run.exact >= 1 and run.unknown >= 1 else 1


def cmd_predict(
    *,
    drawing: Path | None,
    design: Path | None,
    info: Path | None,
    price_book: Path | None,
    out: Path | None,
    pipeline: str = "v1sel_median",
) -> int:
    from dyar_ai_engine.audit.split import load_holdout_lock
    from dyar_ai_engine.mvp.predict import run_predict

    settings = load_settings()
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    if out is not None:
        artifact_root = out
    lock = load_holdout_lock(artifact_root)
    holdout_id = str(lock["anon_id"]) if lock else None
    vision = None
    if pipeline.endswith(("_opencv", "_semantic")):
        from dyar_ai_engine.mvp.render_pages import load_render_deck
        from dyar_ai_engine.mvp.vision_compare import semantic_evidence
        from dyar_ai_engine.mvp.vision_semantic import summarize_opencv

        deck = load_render_deck(design) if design is not None else None
        if deck is None or not deck.renders:
            print(f"{pipeline} needs --design with interior renders", file=sys.stderr)
            return 2
        vision = (
            summarize_opencv(deck)
            if pipeline.endswith("_opencv")
            else semantic_evidence(deck, artifact_root, run_missing=True)
        )
    run = run_predict(
        artifact_root=artifact_root,
        drawing=drawing,
        design=design,
        info=info,
        price_book=price_book,
        holdout_anon_id=holdout_id,
        pipeline=pipeline,
        vision=vision,
    )
    payload = {
        "run_id": run.result.run_id,
        "training": False,
        "synthetic": False,
        "line_count": len(run.result.lines),
        "project_total_complete": run.result.project_total_complete,
        "baselines_used": run.result.baselines_used,
        "models_trained": run.result.models_trained,
        "files": run.files,
        "directory": str(run.directory),
        "holdout_excluded": True,
        "banner": run.result.banner,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if run.result.lines else 1


def cmd_external_ingest(*, external_root: Path | None) -> int:
    from dyar_ai_engine.external.ingest import ingest_external
    from dyar_ai_engine.external.learn import apply_external_taxonomy

    settings = load_settings()
    artifact = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    root = external_root or Path(os.environ.get("DYAR_EXTERNAL_ROOT", "external-data"))
    payload = ingest_external(external_root=root, artifact_root=artifact)
    payload["learned"] = apply_external_taxonomy(artifact)
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0


def cmd_acquire_global(*, raw_root: Path | None, skip_download: bool) -> int:
    from dyar_ai_engine.external.pipeline import run_global_engineering

    settings = load_settings()
    artifact = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    root = raw_root or Path(os.environ.get("DYAR_EXTERNAL_RAW", "external-raw"))
    payload = run_global_engineering(
        raw_root=root,
        artifact_root=artifact,
        acquire=not skip_download,
    )
    print(
        json.dumps(
            {
                "counts": payload.get("counts"),
                "egyptian_prices": payload.get("egyptian_prices"),
                "large_ifc": (payload.get("large_ifc") or {}).get("status"),
                "mlstruct": (payload.get("mlstruct") or {}).get("status"),
                "foreign_rates_converted_to_egp": False,
                "ninth_project_trained": False,
            },
            indent=2,
            ensure_ascii=False,
            default=str,
        )
    )
    return 0


def cmd_egypt_prices(*, capmas: Path | None) -> int:
    from dyar_ai_engine.audit.split import load_holdout_lock
    from dyar_ai_engine.pricing.egypt import build_egyptian_book

    settings = load_settings()
    artifact = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    lock = load_holdout_lock(artifact) or {}
    payload = build_egyptian_book(
        book_path=artifact / "pricing" / "egypt-v1.sqlite",
        capmas_parquet=capmas,
        dyar_history=artifact / "etl" / "v3" / "price_history.parquet",
        holdout_id=str(lock.get("anon_id") or ""),
        manifest_path=artifact / "pricing" / "egypt-v1-manifest.json",
    )
    print(json.dumps(payload.get("coverage"), indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_eval_letters(*, prior: Path | None) -> int:
    from dyar_ai_engine.evaluation.letters import report_letters

    settings = load_settings()
    artifact = Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")
    payload = report_letters(artifact_root=artifact, prior_dir=prior)
    print(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_external_evaluate() -> int:
    from dyar_ai_engine.external.evaluate import run_external_experiment

    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        print("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required", file=sys.stderr)
        return 3
    root = Path(os.environ.get("DYAR_EXTERNAL_ROOT", "external-data"))
    payload = run_external_experiment(
        data_root=Path(settings.data_root),
        artifact_root=Path(settings.artifact_root),
        drive_folder_id=settings.drive_folder_id,
        external_root=root,
    )
    print(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_mvp_evaluate() -> int:
    from dyar_ai_engine.mvp.evaluate import run_lopo
    from dyar_ai_engine.mvp.sensitivity import run_sensitivity

    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        print("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required", file=sys.stderr)
        return 3
    artifact = Path(settings.artifact_root)
    lock = None
    try:
        from dyar_ai_engine.audit.split import load_holdout_lock

        lock = load_holdout_lock(artifact)
    except Exception:
        lock = None
    holdout_id = str(lock["anon_id"]) if lock else None
    payload = run_lopo(
        data_root=Path(settings.data_root),
        artifact_root=artifact,
        drive_folder_id=settings.drive_folder_id,
    )
    payload["sensitivity"] = run_sensitivity(artifact, holdout_anon_id=holdout_id)
    try:
        from dyar_ai_engine.mvp.vision_pilot import run_vision_pilot

        payload["vision_pilot"] = run_vision_pilot(
            data_root=Path(settings.data_root),
            artifact_root=artifact,
            drive_folder_id=settings.drive_folder_id,
        )
    except Exception as exc:
        payload["vision_pilot"] = {"error": str(exc), "remote_api_called": False}
    print(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_vision_semantic(*, pilot: bool) -> int:
    from dyar_ai_engine.mvp.vision_compare import run_inference

    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        print("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required", file=sys.stderr)
        return 3
    payload = run_inference(
        data_root=Path(settings.data_root),
        artifact_root=Path(settings.artifact_root),
        drive_folder_id=settings.drive_folder_id,
        pilot=pilot,
    )
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if not payload["failed"] else 1


def cmd_vision_compare() -> int:
    from dyar_ai_engine.mvp.vision_compare import run_comparison

    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        print("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required", file=sys.stderr)
        return 3
    payload = run_comparison(
        data_root=Path(settings.data_root),
        artifact_root=Path(settings.artifact_root),
        drive_folder_id=settings.drive_folder_id,
    )
    payload.pop("projects")
    print(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_mvp_experiment() -> int:
    from dyar_ai_engine.mvp.experiment import run_experiment

    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        print("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required", file=sys.stderr)
        return 3
    run, metrics, comparison = run_experiment(
        data_root=Path(settings.data_root),
        artifact_root=Path(settings.artifact_root),
        drive_folder_id=settings.drive_folder_id,
    )
    payload = {
        "training": False,
        "synthetic": False,
        "run_id": run.result.run_id,
        "target_anon_id": run.result.target_anon_id,
        "metrics": metrics.__dict__,
        "files": run.files,
        "comparison": str(comparison),
        "directory": str(run.directory),
        "models_trained": run.result.models_trained,
        "baselines_used": run.result.baselines_used,
        "layout_knowledge_leak": True,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return 0


def cmd_train(*, synthetic: bool) -> int:
    from dyar_ai_engine.train.engine import run_synthetic_training, sanitized_payload, write_counts

    if not synthetic:
        print(
            "Real-dataset training is blocked: Drive is not synced, holdout stays locked. "
            "Pass --synthetic for the software-test corpus.",
            file=sys.stderr,
        )
        return 3
    settings = load_settings()
    artifact_root = Path(settings.artifact_root) if settings.artifact_root else None
    run = run_synthetic_training(artifact_root)
    if artifact_root is not None:
        write_counts(run, artifact_root)
    payload = sanitized_payload(run)
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if run.holdout_used is False and run.n_development_projects >= 2 else 1


def cmd_ingest(*, drive: bool, discover_only: bool, gdown_public: bool, folder_id: str) -> int:
    if gdown_public:
        settings = load_settings()
        target = folder_id or settings.drive_folder_id
        try:
            assert_gdown_authorized(settings, target)
        except (DriveGdownForbiddenError, DriveCredentialsMissingError) as exc:
            print(str(exc), file=sys.stderr)
            return 2
        print(
            "gdown authorization passed; use a dedicated public folder, not sync --drive",
            file=sys.stderr,
        )
        return 2
    if not drive:
        print(
            "Pass --drive to run read-only Drive ingest, or use discover/sync.",
            file=sys.stderr,
        )
        print(OWNER_SETUP_STEPS, file=sys.stderr)
        return 2
    return _run_sync(folder_id=folder_id, download=not discover_only)


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == "version":
        return cmd_version()
    if args.command == "doctor":
        return cmd_doctor()
    if args.command == "status":
        return cmd_status()
    if args.command == "parts":
        return cmd_parts()
    if args.command == "fixtures":
        return cmd_fixtures(args.out)
    if args.command == "discover":
        return cmd_discover(folder_id=args.folder_id)
    if args.command == "sync":
        return cmd_sync(
            folder_id=args.folder_id,
            discover_only=args.discover_only,
            development_only=args.development_only,
            locked_id=args.locked_id,
        )
    if args.command == "ingest":
        return cmd_ingest(
            drive=args.drive,
            discover_only=args.discover_only,
            gdown_public=args.gdown_public,
            folder_id=args.folder_id,
        )
    if args.command == "audit":
        return cmd_audit(synthetic=args.synthetic, tree=args.tree)
    if args.command == "etl":
        return cmd_etl(synthetic=args.synthetic, tree=args.tree)
    if args.command == "finance":
        return cmd_finance(synthetic=args.synthetic, golden=args.golden)
    if args.command == "drawings":
        return cmd_drawings(synthetic=args.synthetic, pdf=args.pdf)
    if args.command == "vision":
        return cmd_vision(synthetic=args.synthetic, pdf=args.pdf)
    if args.command == "quantities":
        return cmd_quantities(synthetic=args.synthetic)
    if args.command == "pricing":
        return cmd_pricing(synthetic=args.synthetic)
    if args.command == "train":
        return cmd_train(synthetic=args.synthetic)
    if args.command == "predict":
        return cmd_predict(
            drawing=args.drawing,
            design=args.design,
            info=args.info,
            price_book=args.price_book,
            out=args.out,
            pipeline=args.pipeline,
        )
    if args.command == "mvp-experiment":
        return cmd_mvp_experiment()
    if args.command == "mvp-evaluate":
        return cmd_mvp_evaluate()
    if args.command == "vision-semantic":
        return cmd_vision_semantic(pilot=args.pilot)
    if args.command == "vision-compare":
        return cmd_vision_compare()
    if args.command == "external-ingest":
        return cmd_external_ingest(external_root=args.external_root)
    if args.command == "external-evaluate":
        return cmd_external_evaluate()
    if args.command == "acquire-global":
        return cmd_acquire_global(raw_root=args.raw_root, skip_download=args.skip_download)
    if args.command == "egypt-prices":
        return cmd_egypt_prices(capmas=args.capmas)
    if args.command == "eval-letters":
        return cmd_eval_letters(prior=args.prior)
    if args.command == "estimate":
        from dyar_ai_engine.estimator.cli import cmd_estimate

        return cmd_estimate(
            infos=args.info,
            drawings=args.drawing,
            designs=args.design,
            specs=args.spec,
            price_book=args.price_book,
            project_name=args.project_name,
            exclude_project=args.exclude_project,
            visual=args.visual,
            strategy_config=args.strategy_config,
        )
    if args.command == "app":
        from dyar_ai_engine.estimator.cli import cmd_app

        return cmd_app(port=args.port)
    if args.command == "vision-prepare":
        from dyar_ai_engine.estimator.cli import cmd_vision_prepare

        return cmd_vision_prepare(design=args.design)
    if args.command == "vision-analyze":
        from dyar_ai_engine.estimator.cli import cmd_vision_analyze

        return cmd_vision_analyze(run_id=args.run_id)
    if args.command == "measurements-apply":
        from dyar_ai_engine.estimator.cli import cmd_measurements_apply

        return cmd_measurements_apply(run_id=args.run_id, path=args.file)
    if args.command == "dataset-add":
        from dyar_ai_engine.estimator.cli import cmd_dataset_add

        return cmd_dataset_add(
            name=args.name,
            infos=args.info,
            drawings=args.drawing,
            designs=args.design,
            specs=args.spec,
            boqs=args.boq,
            executed=args.executed,
            certificates=args.certificate,
            prices=args.prices,
        )
    if args.command == "dataset-approve-labels":
        from dyar_ai_engine.estimator.cli import cmd_dataset_approve

        return cmd_dataset_approve(project_id=args.project_id, reason=args.reason)
    if args.command == "canonical-export":
        from dyar_ai_engine.estimator.cli import cmd_canonical_export

        return cmd_canonical_export(run_id=args.run_id)
    if args.command == "canonical-import":
        from dyar_ai_engine.estimator.cli import cmd_canonical_import

        return cmd_canonical_import(workbook=args.workbook)
    parser.error(f"unknown command {args.command}")
    return 2
