from fastapi.testclient import TestClient

from dyar_ai_engine.api import create_app


def test_health_has_no_erp_integration() -> None:
    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["erp_integration"] is False
    assert body["drive_download"] is False
