from dyar_ai_engine.drive.mime import classify_mime, is_downloadable, validate_magic
from dyar_ai_engine.drive.types import FileKind


def test_primary_and_other_types() -> None:
    assert classify_mime("application/pdf") is FileKind.PRIMARY_PDF
    assert classify_mime("text/plain") is FileKind.PRIMARY_TXT
    assert (
        classify_mime("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        is FileKind.PRIMARY_XLSX
    )
    assert classify_mime("application/vnd.google-apps.document") is FileKind.GOOGLE_WORKSPACE
    assert classify_mime("application/vnd.google-apps.shortcut") is FileKind.SHORTCUT
    assert classify_mime("image/png") is FileKind.OTHER_BINARY
    assert classify_mime("application/vnd.google-apps.folder") is FileKind.FOLDER


def test_downloadable_kinds() -> None:
    assert is_downloadable(FileKind.PRIMARY_PDF)
    assert is_downloadable(FileKind.OTHER_BINARY)
    assert not is_downloadable(FileKind.GOOGLE_WORKSPACE)
    assert not is_downloadable(FileKind.SHORTCUT)
    assert not is_downloadable(FileKind.FOLDER)


def test_magic_validation() -> None:
    assert validate_magic(FileKind.PRIMARY_PDF, b"%PDF-1.4") is None
    assert validate_magic(FileKind.PRIMARY_PDF, b"NOTPDF") is not None
    assert validate_magic(FileKind.PRIMARY_XLSX, b"PK\x03\x04") is None
    assert validate_magic(FileKind.PRIMARY_XLSX, b"%PDF") is not None
    assert validate_magic(FileKind.PRIMARY_TXT, b"hello") is None
