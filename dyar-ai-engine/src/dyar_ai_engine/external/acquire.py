"""Download licensed global engineering datasets. Licenses are checked, not assumed."""

from __future__ import annotations

import json
import os
import subprocess
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dyar_ai_engine.external.records import sha256_file, write_json

USER_AGENT = "DYAR-ai-engine/0.9.4 (research; +https://github.com/muabushama/dyar)"


@dataclass(frozen=True)
class RemoteSource:
    id: str
    title: str
    license: str
    commercial_use: str
    license_token: str
    kind: str
    independent_unit: str
    urls: dict[str, str]
    notes: str
    download: str = "pending"


SOURCES: tuple[RemoteSource, ...] = (
    RemoteSource(
        id="resplan",
        title="ResPlan residential floor plans",
        license="CC-BY-4.0",
        commercial_use="yes-with-attribution",
        license_token="Creative Commons Attribution 4.0",
        kind="geometry",
        independent_unit="plan",
        urls={
            "license": "https://raw.githubusercontent.com/m-agour/ResPlan/main/LICENSE",
            "split": "https://raw.githubusercontent.com/m-agour/ResPlan/main/split.json",
            "zip": "https://github.com/m-agour/ResPlan/raw/main/ResPlan.zip",
        },
        notes=(
            "GitHub LICENSE is CC BY 4.0 for data. Kaggle listing also shows CC BY-NC-SA 4.0; "
            "this engine uses the GitHub author LICENSE only. "
            "Pickle is converted in an isolated process."
        ),
    ),
    RemoteSource(
        id="gni-bim",
        title="GNI BIM Dataset",
        license="CC-BY-4.0",
        commercial_use="yes-with-attribution",
        license_token="Creative Commons Attribution 4.0",
        kind="ifc",
        independent_unit="ifc_file",
        urls={
            "license": "https://zenodo.org/api/records/19722012/files/LICENSE/content",
            "fundamentals": "https://zenodo.org/api/records/19722012/files/2025_BIMfundamentals.zip/content",
            "projects": "https://zenodo.org/api/records/19722012/files/2026_BIMprojects.zip/content",
        },
        notes="TUM Georg Nemetschek Institute student IFC, Zenodo 19722012.",
    ),
    RemoteSource(
        id="large-scale-ifc",
        title="A Large-Scale 3D IFC Dataset",
        license="CC-BY-4.0",
        commercial_use="embargoed",
        license_token="cc-by-4.0",
        kind="ifc",
        independent_unit="generated_building",
        urls={"record": "https://zenodo.org/api/records/23319644"},
        notes=(
            "Successor of deleted Zenodo 20788323 (removed for personal-data). "
            "Record 23319644 is CC BY 4.0 but embargoed until 2027-02-15. Files empty until then."
        ),
        download="embargoed",
    ),
    RemoteSource(
        id="mlstruct-fp",
        title="MLSTRUCT-FP",
        license="library-MIT; dataset-unverified",
        commercial_use="not-established",
        license_token="MIT License",
        kind="floorplan-images",
        independent_unit="floor",
        urls={"library_license": "https://github.com/MLSTRUCT/MLStructFP/raw/master/LICENSE"},
        notes="Dataset is form-gated. Library MIT is not a dataset grant. Not downloaded.",
        download="blocked-form-gated",
    ),
    RemoteSource(
        id="capmas-egypt-retail",
        title="CAPMAS average retail prices of building materials",
        license="official-statistics-packaging",
        commercial_use="reference-material-cost-only",
        license_token="CAPMAS",
        kind="egyptian-prices",
        independent_unit="indicator_month",
        urls={
            "parquet": (
                "https://huggingface.co/datasets/electricsheepafrica/"
                "africa-egypt-capmas-average-retail-prices-for-key-construction-materials-aa8573d4/"
                "resolve/main/data/train-00000-of-00001.parquet"
            ),
            "readme": (
                "https://huggingface.co/datasets/electricsheepafrica/"
                "africa-egypt-capmas-average-retail-prices-for-key-construction-materials-aa8573d4/"
                "raw/main/README.md"
            ),
        },
        notes=(
            "Values are CAPMAS Egypt publication 72 retail prices in L.E./EGP. "
            "Hugging Face packaging is license:other; used as dated material costs, "
            "never selling rates, "
            "never FX conversion."
        ),
    ),
    RemoteSource(
        id="mhuc-egypt-bulletin",
        title="MHUC 2026 building-materials bulletin",
        license="government-publication",
        commercial_use="reference-listing",
        license_token="وزارة الإسكان",
        kind="egyptian-prices",
        independent_unit="bulletin",
        urls={"pdf": "https://img.mhuc.gov.eg/images/db7e1188-146e-4fa6-a7bd-cd1d3a46a427.pdf"},
        notes="Official MHUC bulletin PDF. Extracted EGP rows stay dated material references.",
    ),
)


def fetch_url(url: str, dest: Path, *, timeout: int = 1800) -> dict[str, Any]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and dest.stat().st_size > 0:
        return {
            "path": str(dest),
            "bytes": dest.stat().st_size,
            "reused": True,
            "sha256": sha256_file(dest),
        }
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    partial = dest.with_name(dest.name + ".partial")
    with urllib.request.urlopen(request, timeout=timeout) as response, partial.open("wb") as out:
        while True:
            chunk = response.read(1 << 20)
            if not chunk:
                break
            out.write(chunk)
    partial.replace(dest)
    return {
        "path": str(dest),
        "bytes": dest.stat().st_size,
        "reused": False,
        "sha256": sha256_file(dest),
    }


def verify_license_text(path: Path, token: str) -> bool:
    if not path.is_file():
        return False
    text = path.read_text(encoding="utf-8", errors="replace")
    return token.casefold() in text.casefold()


def acquire_source(source: RemoteSource, raw_root: Path) -> dict[str, Any]:
    dest_dir = Path(raw_root) / source.id
    dest_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, Any] = {}
    errors: list[str] = []
    if source.download.startswith("blocked") or source.download == "embargoed":
        status = source.download
        if source.id == "large-scale-ifc":
            try:
                files["record"] = fetch_url(source.urls["record"], dest_dir / "record.json")
            except Exception as exc:  # noqa: BLE001
                errors.append(str(exc))
        return _result(source, status=status, files=files, errors=errors, licensed=source.license)
    for name, url in source.urls.items():
        target = dest_dir / Path(url.split("?")[0]).name
        if name == "license" or name.endswith("license"):
            target = dest_dir / "LICENSE.txt"
        if name == "readme":
            target = dest_dir / "README.md"
        if name == "parquet":
            target = dest_dir / "prices.parquet"
        if name == "pdf":
            target = dest_dir / "bulletin.pdf"
        try:
            files[name] = fetch_url(url, target)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{name}: {exc}")
    licensed = True
    license_path = dest_dir / "LICENSE.txt"
    if source.license_token and license_path.is_file():
        licensed = verify_license_text(license_path, source.license_token)
    elif source.id == "capmas-egypt-retail":
        readme = dest_dir / "README.md"
        licensed = readme.is_file() and "CAPMAS" in readme.read_text(
            encoding="utf-8", errors="replace"
        )
    elif source.id == "mhuc-egypt-bulletin":
        licensed = (dest_dir / "bulletin.pdf").is_file()
    status = "downloaded" if files and not errors else ("partial" if files else "failed")
    return _result(source, status=status, files=files, errors=errors, licensed=licensed)


def acquire_all(raw_root: Path) -> dict[str, Any]:
    rows = [acquire_source(source, raw_root) for source in SOURCES]
    payload = {
        "sources": rows,
        "foreign_rates_converted_to_egp": False,
        "untrusted_pickle_in_credentialed_env": False,
    }
    write_json(payload, Path(raw_root) / "acquisition.json")
    return payload


def convert_resplan_isolated(
    pickle_path: Path,
    out_jsonl: Path,
    *,
    split_json: Path | None = None,
    python_exe: Path | None = None,
) -> dict[str, Any]:
    """Unpickle only in a subprocess whose environment has no credentials."""
    converter = Path(__file__).resolve().parents[3] / "scripts" / "convert_resplan_isolated.py"
    if not converter.is_file():
        raise FileNotFoundError(converter)
    python = str(python_exe or Path(os.environ.get("VIRTUAL_ENV", "")) / "bin" / "python")
    if python == "/bin/python" or not Path(python).exists():
        python = os.environ.get("DYAR_ISOLATED_PYTHON") or "python3.12"
    sandbox = out_jsonl.parent / "resplan-sandbox"
    sandbox.mkdir(parents=True, exist_ok=True)
    env = {
        "PATH": str(Path(python).parent),
        "HOME": str(sandbox),
        "PYTHONNOUSERSITE": "1",
        "LC_ALL": "C.UTF-8",
        "LANG": "C.UTF-8",
    }
    cmd = [python, str(converter), str(pickle_path), str(out_jsonl)]
    if split_json is not None:
        cmd.append(str(split_json))
    proc = subprocess.run(
        cmd, env=env, cwd=str(sandbox), capture_output=True, text=True, check=False
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or "resplan convert failed")
    summary = json.loads(proc.stdout.strip().splitlines()[-1])
    summary["jsonl"] = str(out_jsonl)
    return summary


def _result(
    source: RemoteSource,
    *,
    status: str,
    files: dict[str, Any],
    errors: list[str],
    licensed: bool,
) -> dict[str, Any]:
    return {
        "id": source.id,
        "title": source.title,
        "license": source.license,
        "commercial_use": source.commercial_use,
        "kind": source.kind,
        "independent_unit": source.independent_unit,
        "status": status,
        "licensed": licensed,
        "files": files,
        "errors": errors,
        "notes": source.notes,
        "egyptian_finance": source.kind == "egyptian-prices",
    }
