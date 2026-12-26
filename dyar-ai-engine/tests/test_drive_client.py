import pytest

from dyar_ai_engine.constants import DRIVE_READONLY_SCOPE
from dyar_ai_engine.drive.client import meta_from_resource
from dyar_ai_engine.drive.errors import DriveValidationError
from dyar_ai_engine.drive.ids import assert_drive_id


def test_meta_from_resource_maps_checksums() -> None:
    meta = meta_from_resource(
        {
            "id": "fileAAAA1111",
            "name": "plan.pdf",
            "mimeType": "application/pdf",
            "size": "12",
            "md5Checksum": "d41d8cd98f00b204e9800998ecf8427e",
            "sha256Checksum": "ab" * 32,
            "parents": ["folderRootId01"],
        }
    )
    assert meta.size == 12
    assert meta.md5_checksum is not None
    assert meta.sha256_checksum is not None
    assert not meta.is_folder


def test_drive_id_rejects_query_injection() -> None:
    with pytest.raises(DriveValidationError):
        assert_drive_id("x' or '1'='1")
    assert assert_drive_id("16FMoe27h_M9WoILMcknhP5uMkohBzmqc")


def test_readonly_scope_constant() -> None:
    assert DRIVE_READONLY_SCOPE.endswith("drive.readonly")
    assert "drive.file" not in DRIVE_READONLY_SCOPE
