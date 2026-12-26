from dyar_ai_engine.store import connect, list_artifacts, record_artifact


def test_sqlite_artifact_index(tmp_path) -> None:
    db = tmp_path / "artifacts.sqlite"
    connection = connect(db)
    record_artifact(connection, "syn-1", "fixture", str(tmp_path / "boq_lines.csv"))
    rows = list_artifacts(connection)
    connection.close()
    assert len(rows) == 1
    assert rows[0][0] == "syn-1"
    assert rows[0][1] == "fixture"
