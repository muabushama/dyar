"""Leakage checks. Each one raises; none of them repairs data or continues with a warning."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Literal

import pandas as pd

from dyar_ai_engine.audit.identity import anonymous_project_id, list_project_folders
from dyar_ai_engine.evaluation.errors import LeakageError, ProtocolError
from dyar_ai_engine.evaluation.targets import ProjectTargets

DUPLICATE_PROJECT_OVERLAP = 0.80
PROJECT_COLUMNS = ("anon_id", "project_id")

# --- the locked project ---------------------------------------------------------------------


def check_project_folders(
    tree: Path, *, dataset_id: str, locked_id: str, development_ids: Collection[str]
) -> Path | None:
    """Every folder must be on one of the lock's lists. Returns the locked folder if present."""
    if locked_id in development_ids:
        raise LeakageError("the locked project is listed as a development project")
    locked = None
    for folder in list_project_folders(tree):
        anon_id = anonymous_project_id(dataset_id, folder.relative_to(tree).as_posix())
        if anon_id == locked_id:
            locked = folder
        elif anon_id not in development_ids:
            raise LeakageError("a project folder is on neither list of the holdout lock")
    return locked


def arm_locked_folder_tripwire(folder: Path) -> None:
    """Any Python-level open or listing inside the locked folder now fails, for this process."""
    root = os.path.realpath(folder)

    def hook(event: str, args: tuple) -> None:
        if event not in {"open", "os.listdir", "os.scandir"} or not args:
            return
        raw = args[0]
        if not isinstance(raw, (str, bytes, os.PathLike)):
            return
        path = os.path.realpath(os.fsdecode(raw))
        if path == root or path.startswith(root + os.sep):
            raise LeakageError("the locked project's folder was accessed during an evaluation")

    sys.addaudithook(hook)


# --- folds ----------------------------------------------------------------------------------


def check_split(train: Iterable[str], evaluated: str, *, locked_id: str | None) -> None:
    ids = list(train)
    if evaluated in ids:
        raise LeakageError("the evaluated project is also a training project")
    if locked_id is not None and (locked_id in ids or locked_id == evaluated):
        raise LeakageError("the locked project reached a fold")
    if len(set(ids)) != len(ids):
        raise LeakageError("a training project is listed twice")


def check_group_split(train_groups: Iterable[object], validation_groups: Iterable[object]) -> None:
    """For external examples: one source building or project is never on both sides."""
    left, right = list(train_groups), list(validation_groups)
    if any(pd.isna(group) or str(group).strip() == "" for group in (*left, *right)):
        raise LeakageError("an example has no source building or project, so it cannot be split")
    shared = {str(group) for group in left} & {str(group) for group in right}
    if shared:
        raise LeakageError(f"{len(shared)} source groups are on both sides of the split")


def check_external_examples(
    frame: pd.DataFrame,
    *,
    group_column: str,
    content_columns: list[str],
    known_ids: Collection[str],
) -> None:
    """External rows need a source group, and the same example may not sit in two groups."""
    if group_column not in frame.columns:
        raise LeakageError(f"external data has no {group_column!r} column; it cannot be grouped")
    check_group_split(frame[group_column], [])
    if set(frame[group_column].astype(str)) & set(known_ids):
        raise LeakageError("external data contains a DYAR project")
    content = frame[content_columns].astype(str).agg("\x1f".join, axis=1)
    spread = frame[group_column].astype(str).groupby(content).nunique()
    if (spread > 1).any():
        raise LeakageError(f"{int((spread > 1).sum())} external examples repeat across groups")


def materialize_tables(source: Path, destination: Path, *, excluded: Collection[str]) -> None:
    """Write fold tables that do not contain the excluded projects, then prove it."""
    destination.mkdir(parents=True, exist_ok=True)
    frames = {path.stem: pd.read_parquet(path) for path in sorted(source.glob("*.parquet"))}
    traces = set(excluded)
    kept: dict[str, pd.DataFrame] = {}
    for name, frame in frames.items():
        if frame.empty or "anon_id" not in frame.columns:
            continue
        out = frame["anon_id"].isin(excluded)
        for column in ("source.document_id", "source.sha256", "document_id", "certificate_id"):
            if column in frame.columns:
                traces.update(frame.loc[out, column].dropna().astype(str))
        kept[name] = frame[~out]
    keys: set[str] = set()
    for frame in kept.values():
        if "catalog_key" in frame.columns:
            for key in frame["catalog_key"].dropna().astype(str):
                keys.add(key.removesuffix("|material").removesuffix("|labor"))
    if "boq_catalog" in frames and len(frames["boq_catalog"]):
        # The catalog is pooled over all projects: unfiltered, it holds the evaluated item texts.
        catalog = frames["boq_catalog"]
        kept["boq_catalog"] = catalog[catalog["catalog_key"].astype(str).isin(keys)]
    for name, frame in kept.items():
        check_no_trace(frame, traces, where=name)
        frame.to_parquet(destination / f"{name}.parquet", index=False)


def check_no_trace(frame: pd.DataFrame, traces: Collection[str], *, where: str) -> None:
    for column in frame.columns:
        if frame[column].dtype == object and frame[column].isin(traces).any():
            raise LeakageError(f"{where}.{column} still refers to an excluded project")


def check_prices_as_of(prices: pd.DataFrame, cutoff: date | None) -> dict[str, int]:
    """Refuse a dated price after the prediction date. Count undated prices."""
    column = "price_date_original"
    dates = prices[column].dropna() if column in prices.columns else pd.Series(dtype=str)
    dates = dates[dates.astype(str).str.strip() != ""]
    parsed = pd.to_datetime(dates, errors="coerce", utc=True)
    if parsed.isna().any():
        raise LeakageError("a price date cannot be read, so it cannot be shown to be in the past")
    if len(parsed) and cutoff is None:
        raise LeakageError("dated prices need a prediction date for the evaluated project")
    if len(parsed) and (parsed.dt.date > cutoff).any():
        raise LeakageError("prices from after the prediction date are in the training history")
    return {"dated": int(len(parsed)), "undated": int(len(prices) - len(parsed))}


# --- duplicates -----------------------------------------------------------------------------


def check_duplicate_projects(
    targets: Mapping[str, ProjectTargets], document_hashes: Mapping[str, Collection[str]]
) -> dict[str, object]:
    """A near-copy of the evaluated project in the history would make its fold a lookup."""
    lines = {
        project: {(item.key, item.quantity) for item in value.items if item.status == "required"}
        for project, value in targets.items()
    }
    ids = sorted(lines)
    highest = 0.0
    for index, left in enumerate(ids):
        for right in ids[index + 1 :]:
            union = lines[left] | lines[right]
            overlap = len(lines[left] & lines[right]) / len(union) if union else 0.0
            highest = max(highest, overlap)
            if overlap >= DUPLICATE_PROJECT_OVERLAP:
                raise LeakageError("two development projects have nearly the same BOQ")
    owner: dict[str, str] = {}
    for project, hashes in document_hashes.items():
        for digest in hashes:
            if owner.setdefault(digest, project) != project:
                raise LeakageError("one document file appears in two projects")
    return {"highest_boq_overlap": round(highest, 4), "shared_documents": 0}


def check_predicted_keys(
    predicted: Collection[str], target_keys: Collection[str], history_keys: Collection[str]
) -> None:
    """Keys hash the item text, so a key seen only in the evaluated BOQ cannot be guessed."""
    revealed = (set(predicted) & set(target_keys)) - set(history_keys)
    if revealed:
        raise LeakageError(
            f"{len(revealed)} predicted items exist only in the evaluated project's own BOQ"
        )


# --- shared artifacts -----------------------------------------------------------------------

Kind = Literal["external", "inputs_only", "project_table", "fitted"]


@dataclass(frozen=True)
class SharedArtifact:
    """A file or folder a strategy needs, relative to the artifact root.

    external       no DYAR data went into it
    inputs_only    made only from pre-construction documents, never from a BOQ or certificate
    project_table  Parquet with an `anon_id` or `project_id` column; filtered for every fold
    fitted         trained on DYAR projects; the path must contain `{project}`, one file per fold
    """

    path: str
    kind: Kind
    # Files that existed before the protocol have no provenance file. New ones must have one.
    grandfathered: bool = False


def admit_artifact(
    artifact: SharedArtifact, *, source_root: Path, fold_root: Path, evaluated: str, locked_id: str
) -> None:
    if artifact.kind == "fitted" and "{project}" not in artifact.path:
        raise LeakageError(f"{artifact.path}: one fitted file cannot serve every fold")
    relative = artifact.path.format(project=evaluated)
    source = source_root / relative
    if not source.exists():
        raise ProtocolError(f"declared artifact is missing: {relative}")
    if not artifact.grandfathered:
        _check_provenance(source, artifact.kind, evaluated=evaluated, locked_id=locked_id)
    target = fold_root / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    if artifact.kind == "project_table":
        frame = pd.read_parquet(source)
        column = next((name for name in PROJECT_COLUMNS if name in frame.columns), None)
        if column is None:
            raise LeakageError(f"{relative}: no project column, so the fold cannot be filtered")
        kept = frame[~frame[column].isin({evaluated, locked_id})]
        check_no_trace(kept, {evaluated, locked_id}, where=relative)
        kept.to_parquet(target, index=False)
    elif source.is_dir():
        shutil.copytree(source, target, dirs_exist_ok=True)
    else:
        shutil.copyfile(source, target)


def provenance_path(artifact: Path) -> Path:
    return artifact.with_name(artifact.name + ".provenance.json")


def write_provenance(artifact: Path, *, kind: Kind, fitted_on: Collection[str] = ()) -> Path:
    """Call this where the artifact is made, naming every DYAR project whose data went in."""
    path = provenance_path(artifact)
    payload = {"kind": kind, "fitted_on": sorted(fitted_on), "sha256": hash_path(artifact)}
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def _check_provenance(source: Path, kind: Kind, *, evaluated: str, locked_id: str) -> None:
    path = provenance_path(source)
    if not path.is_file():
        raise LeakageError(f"{source.name} has no provenance file")
    record = json.loads(path.read_text(encoding="utf-8"))
    if record.get("kind") != kind:
        raise LeakageError(f"{source.name} was declared {kind} but recorded {record.get('kind')}")
    if record.get("sha256") != hash_path(source):
        raise LeakageError(f"{source.name} changed after its provenance was recorded")
    used = set(record.get("fitted_on") or ())
    if locked_id in used:
        raise LeakageError(f"{source.name} was fitted on the locked project")
    if kind == "fitted" and not used:
        raise LeakageError(f"{source.name} does not say which projects it was fitted on")
    if kind == "fitted" and evaluated in used:
        raise LeakageError(f"{source.name} was fitted on the project it is evaluated on")
    if kind == "external" and used:
        raise LeakageError(f"{source.name} is declared external but was fitted on DYAR projects")


def hash_path(path: Path) -> str:
    """SHA-256 of a file, or of the names and contents of every file in a folder."""
    digest = hashlib.sha256()
    if path.is_dir():
        for item in sorted(entry for entry in path.rglob("*") if entry.is_file()):
            digest.update(item.relative_to(path).as_posix().encode("utf-8") + b"\0")
            digest.update(hash_path(item).encode("ascii"))
        return digest.hexdigest()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()
