from pathlib import Path

from dyar_ai_engine.audit.issues import IssueCode
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.synthetic import write_synthetic_audit_corpus
from dyar_ai_engine.audit.xlsx import audit_xlsx
from dyar_ai_engine.drive.checksums import sha256_file


def test_xlsx_flags_mismatch_merged_and_does_not_write(tmp_path: Path) -> None:
    tree = write_synthetic_audit_corpus(tmp_path / "corpus")
    cert = tree / "SYNTH-Beta" / "final-certificate.xlsx"
    before = sha256_file(cert)
    issues = audit_xlsx(cert, anon_id="anon-test", role=FileRole.XLSX_CERTIFICATE)
    codes = {issue.code for issue in issues}
    assert IssueCode.SUSPICIOUS_CALC in codes
    assert IssueCode.MERGED_CELLS in codes
    assert IssueCode.MISSING_PRICE_DATE in codes
    assert IssueCode.UNIT_INCONSISTENCY in codes
    assert IssueCode.FORMULA_WITHOUT_CACHE in codes
    assert sha256_file(cert) == before
