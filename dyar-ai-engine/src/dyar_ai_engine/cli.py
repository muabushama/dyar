"""CLI foundation for the isolated AI engine."""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path

from dyar_ai_engine.config import PLACEHOLDER_KEYS, load_settings
from dyar_ai_engine.constants import (
    DEVICE_DEFAULT,
    DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE,
    PHASE,
    __version__,
)
from dyar_ai_engine.fixtures import write_workspace_fixtures
from dyar_ai_engine.ingest import DriveDownloadForbiddenError, ingest_from_drive
from dyar_ai_engine.parts import ENGINE_PARTS
from dyar_ai_engine.pdf import PdfBackendError, load_pdf_backend


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="dyar-ai",
        description="DYAR AI Engine CLI (Phase 0A). Isolated from the ERP.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("version", help="Print package version and phase")
    sub.add_parser("doctor", help="Check Python, device, PDF backend, and env placeholders")
    sub.add_parser("status", help="Print phase and engine parts")
    sub.add_parser("parts", help="List the twelve hybrid engine parts")

    fixtures = sub.add_parser("fixtures", help="Write synthetic fixtures only")
    fixtures.add_argument(
        "--out",
        type=Path,
        default=Path("artifacts/synthetic"),
        help="Output directory (gitignored by default)",
    )

    ingest = sub.add_parser("ingest", help="Ingest — Drive download is disabled")
    ingest.add_argument(
        "--drive",
        action="store_true",
        help="Attempt Drive ingest (always refused in Phase 0A)",
    )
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
    report = {
        "phase": PHASE,
        "python": sys.version.split()[0],
        "python_3_12": python_ok,
        "device": settings.device,
        "pdf_backend": pdf_status,
        "drive_download_enabled": False,
        "placeholder_keys": list(PLACEHOLDER_KEYS),
        "drive_configured": settings.drive_configured(),
    }
    print(json.dumps(report, indent=2))
    return 0 if python_ok and pdf_ok and settings.device == "cpu" else 1


def cmd_status() -> int:
    payload = {
        "phase": PHASE,
        "version": __version__,
        "parts": list(ENGINE_PARTS),
        "drive_download": False,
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


def cmd_ingest(*, drive: bool) -> int:
    if drive:
        try:
            ingest_from_drive()
        except DriveDownloadForbiddenError as exc:
            print(str(exc), file=sys.stderr)
            return 2
    print(DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE, file=sys.stderr)
    return 2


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
    if args.command == "ingest":
        return cmd_ingest(drive=args.drive)
    parser.error(f"unknown command {args.command}")
    return 2
