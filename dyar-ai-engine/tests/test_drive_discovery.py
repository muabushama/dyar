import hashlib

from dyar_ai_engine.drive.checksums import sha256_bytes
from dyar_ai_engine.drive.discovery import discover_dataset
from dyar_ai_engine.drive.memory import MemoryDriveClient
from dyar_ai_engine.drive.memory import memory_meta as meta
from dyar_ai_engine.drive.types import EntryStatus, FileKind

DOC = "application/vnd.google-apps.document"
FOLDER = "application/vnd.google-apps.folder"
PDF = "application/pdf"
TXT = "text/plain"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

ROOT = "folderRootId01"


def _pdf(name: bytes = b"synthetic") -> bytes:
    return b"%PDF-1.4\n" + name + b"\n%%EOF\n"


def test_recursive_pagination_arabic_and_other_types() -> None:
    client = MemoryDriveClient()
    client.add(meta(ROOT, "root", FOLDER))
    client.add(meta("projAr001aaa", "مشروع-الفيلا", FOLDER, parent=ROOT))
    client.add(meta("projEn001bbb", "Villa-B", FOLDER, parent=ROOT))
    nested = "nestedFld001"
    client.add(meta(nested, "drawings", FOLDER, parent="projAr001aaa"))
    pdf = _pdf(b"arabic-plan")
    client.add(
        meta(
            "pdfFile001aaa",
            "خطة.pdf",
            PDF,
            parent=nested,
            sha256=sha256_bytes(pdf),
            md5=hashlib.md5(pdf, usedforsecurity=False).hexdigest(),
        ),
        pdf,
    )
    client.add(meta("txtFile001aaa", "notes.txt", TXT, parent="projEn001bbb"), b"SYNTHETIC notes")
    client.add(meta("xlsxFile01aaa", "BOQ.xlsx", XLSX, parent="projEn001bbb"), b"PK\x03\x04SYNTH")
    client.add(meta("gdocFile01aaa", "Meeting notes", DOC, parent="projEn001bbb"))
    client.add(meta("pngFile001aaa", "photo.png", "image/png", parent="projEn001bbb"), b"\x89PNG")

    result = discover_dataset(client, ROOT, page_size=2)
    assert client.list_calls >= 3
    names = {entry.name for entry in result.entries}
    assert "مشروع-الفيلا" in names
    assert "خطة.pdf" in names
    assert "Villa-B" in names
    kinds = {entry.kind for entry in result.entries}
    assert FileKind.GOOGLE_WORKSPACE in kinds
    assert FileKind.OTHER_BINARY in kinds
    gdoc = next(e for e in result.entries if e.kind is FileKind.GOOGLE_WORKSPACE)
    assert gdoc.downloadable is False
    assert gdoc.status is not EntryStatus.FAILED
    assert any("Workspace" in r or "exported" in r for r in gdoc.reasons)
    assert len(result.project_folders) == 2
    counts = result.counts
    assert counts["project_folders"] == 2
    assert counts["failed"] == 0


def test_duplicate_names_and_ids() -> None:
    client = MemoryDriveClient()
    client.add(meta(ROOT, "root", FOLDER))
    client.add(meta("projDup01aaa", "P", FOLDER, parent=ROOT))
    blob = _pdf(b"one")
    client.add(meta("fileAAAA1111", "plan.pdf", PDF, parent="projDup01aaa"), blob)
    client.add(meta("fileBBBB2222", "plan.pdf", PDF, parent="projDup01aaa"), blob)
    # Same id listed twice via a second parent folder
    client.add(meta("projDup02bbb", "Q", FOLDER, parent=ROOT))
    client.children.setdefault("projDup02bbb", []).append("fileAAAA1111")

    result = discover_dataset(client, ROOT, page_size=10)
    pdfs = [e for e in result.entries if e.name == "plan.pdf" or "plan__" in e.relative_path]
    assert any(e.name_collision for e in result.entries)
    assert any(e.duplicate_id for e in result.entries)
    rels = [e.relative_path for e in pdfs]
    assert len(set(rels)) == len(rels)


def test_path_traversal_name_is_recorded_not_silent() -> None:
    client = MemoryDriveClient()
    client.add(meta(ROOT, "root", FOLDER))
    client.add(meta("projBad01aaa", "P", FOLDER, parent=ROOT))
    client.add(meta("evilFile01aaa", "../secret.pdf", PDF, parent="projBad01aaa"), _pdf())
    result = discover_dataset(client, ROOT, page_size=10)
    failed = [e for e in result.entries if e.status is EntryStatus.FAILED]
    assert failed
    assert result.counts["failed"] >= 1
    assert any("unsafe name" in err for err in result.errors)
