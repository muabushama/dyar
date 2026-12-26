"""FastAPI stub for future ERP integration. Not wired to DYAR Express/Next."""

from __future__ import annotations

from fastapi import FastAPI

from dyar_ai_engine.constants import PHASE, __version__


def create_app() -> FastAPI:
    app = FastAPI(
        title="DYAR AI Engine",
        version=__version__,
        description="Future integration surface only. No ERP routes. Drive ingest is CLI-only.",
    )

    @app.get("/health")
    def health() -> dict[str, str | bool]:
        return {
            "status": "ok",
            "phase": PHASE,
            "erp_integration": False,
            "drive_download": False,
        }

    return app
