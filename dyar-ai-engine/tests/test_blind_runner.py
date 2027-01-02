"""Blind-runner guards. Synthetic files only; the locked project is never opened."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from dyar_ai_engine.evaluation.blind import (
    admit_inputs,
    fetch_inputs,
    seal,
    unseal_and_compare,
    verify,
)
from dyar_ai_engine.evaluation.errors import LeakageError, ProtocolError
from dyar_ai_engine.evaluation.protocol import protocol_hash


def _manifest(path: Path) -> Path:
    import subprocess

    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    payload = {
        "commit": commit,
        "metric_definitions": protocol_hash(),
        "artifacts": {},
        "etl_version": "v3",
    }
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def test_stages_cannot_run_out_of_order(tmp_path: Path) -> None:
    with pytest.raises(ProtocolError, match="VERIFY"):
        admit_inputs(tmp_path, tmp_path, project_id="anon-eval")
    verify(tmp_path, _manifest(tmp_path / "manifest.json"), rehearsal=True)
    with pytest.raises(ProtocolError, match="expected stage PREDICT"):
        seal(tmp_path)


def test_target_files_are_refused_without_being_opened(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    _plan_pdf(project / "plan-2d.pdf")
    secret = project / "certificate.xlsx"
    secret.write_bytes(b"secret-target")
    verify(tmp_path, _manifest(tmp_path / "manifest.json"), rehearsal=True)
    result = admit_inputs(tmp_path, project, project_id="anon-eval")
    assert result["admitted"] == 1
    assert result["refused"]
    copied = list((tmp_path / "blind" / "inputs").iterdir())
    assert len(copied) == 1
    assert secret.read_bytes() == b"secret-target"


def test_content_refuses_a_spreadsheet_and_a_certificate_text(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    _plan_pdf(project / "plan-2d.pdf")
    (project / "notes.txt").write_text("مستخلص المشروع", encoding="utf-8")
    (project / "sheet.xlsx").write_bytes(b"PK")
    verify(tmp_path, _manifest(tmp_path / "manifest.json"), rehearsal=True)
    result = admit_inputs(tmp_path, project, project_id="anon-eval")
    assert result["admitted"] == 1
    assert len(result["refused"]) == 2


def test_a_scan_named_like_a_drawing_needs_confirmation(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    _plan_pdf(project / "plan-2d.pdf")
    _scan_pdf(project / "scan-2d.pdf")
    verify(tmp_path, _manifest(tmp_path / "manifest.json"), rehearsal=True)
    result = admit_inputs(tmp_path, project, project_id="anon-eval")
    assert result["admitted"] == 1
    assert result["refused"] == [
        {"id": result["refused"][0]["id"], "reason": "needs owner confirmation"}
    ]


def test_certificate_fetch_waits_for_the_seal(tmp_path: Path) -> None:
    source = tmp_path / "source"
    source.mkdir()
    (source / "certificate.xlsx").write_bytes(b"later")
    with pytest.raises(LeakageError, match="after the predictions are sealed"):
        fetch_inputs(tmp_path, source, certificate=True)


def test_tampering_and_a_second_comparison_are_refused(tmp_path: Path) -> None:
    verify(tmp_path, _manifest(tmp_path / "manifest.json"), rehearsal=True)
    state_path = tmp_path / "blind" / "state.json"
    state = json.loads(state_path.read_text(encoding="utf-8"))
    prediction = tmp_path / "blind" / "prediction.json"
    prediction.write_text('{"run_id":"x","lines":[]}\n', encoding="utf-8")
    state.update(stage="PREDICT", prediction_sha256="0" * 64, project_id="anon-eval")
    state_path.write_text(json.dumps(state), encoding="utf-8")
    with pytest.raises(ProtocolError, match="changed before it was sealed"):
        seal(tmp_path)

    state.update(stage="SEAL", prediction_sha256=_sha(prediction))
    state_path.write_text(json.dumps(state), encoding="utf-8")
    (tmp_path / "blind" / "seal.json").write_text(
        json.dumps({"prediction_sha256": _sha(prediction)}), encoding="utf-8"
    )
    prediction.write_text('{"run_id":"changed"}\n', encoding="utf-8")
    with pytest.raises(ProtocolError, match="sealed prediction was changed"):
        unseal_and_compare(tmp_path, artifact_root=tmp_path, confirm=True)

    (tmp_path / "blind" / "compared.marker").write_text("done\n", encoding="utf-8")
    with pytest.raises(ProtocolError, match="already been compared"):
        unseal_and_compare(tmp_path, artifact_root=tmp_path, confirm=True)


def _plan_pdf(path: Path) -> None:
    lines = "\n".join(f"{i} 0 m {i} 40 l S" for i in range(220))
    _write_pdf(path, lines)


def _scan_pdf(path: Path) -> None:
    _write_pdf(path, "q 200 0 0 200 0 0 cm /Im0 Do Q", image=True)


def _write_pdf(path: Path, content: str, *, image: bool = False) -> None:
    stream = content.encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R"
            + (b" /Resources << /XObject << /Im0 5 0 R >> >>" if image else b"")
            + b" >>"
        ),
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
    ]
    if image:
        pixels = b"\xff\x00\x00"
        objects.append(
            b"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 "
            b"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 3 >>\nstream\n"
            + pixels
            + b"\nendstream"
        )
    body = b"%PDF-1.4\n"
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(body))
        body += f"{index} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"
    xref = len(body)
    body += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii")
    for offset in offsets[1:]:
        body += f"{offset:010d} 00000 n \n".encode("ascii")
    body += (
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode("ascii")
    path.write_bytes(body)


def _sha(path: Path) -> str:
    import hashlib

    return hashlib.sha256(path.read_bytes()).hexdigest()
