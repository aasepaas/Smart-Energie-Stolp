"""The API of the training pipeline: health, token check and queueing of runs."""

import threading

import pytest
from fastapi.testclient import TestClient

from training_pipeline import training_orchestrator

CALLER = "test-processing"


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setenv("BACKEND_API_URL", "http://backend-api/v1")
    monkeypatch.setenv("SES_TOKEN_TRAINING", "test-training")
    monkeypatch.setenv("SES_TOKEN_PROCESSING", CALLER)
    started, release, runs = threading.Event(), threading.Event(), []

    def slow_run(settings, request):
        runs.append(request)
        started.set()
        release.wait(5)

    monkeypatch.setattr(training_orchestrator, "run_training_run", slow_run)
    with TestClient(training_orchestrator.app) as client:
        yield client, started, release, runs
        release.set()


def test_health_needs_no_token(api):
    client, *_ = api
    assert client.get("/health").json() == {"status": "ok"}


def test_training_run_needs_the_processing_token(api):
    client, *_ = api
    assert client.post("/training-runs").status_code == 401
    assert client.post("/training-runs", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_runs_are_queued_and_merged(api):
    client, started, release, runs = api
    headers = {"Authorization": f"Bearer {CALLER}"}
    body = {"import_id": "imp-1", "period_start": "2026-06-01T00:00:00+00:00",
            "period_end": "2026-07-01T00:00:00+00:00"}

    first = client.post("/training-runs", headers=headers, json=body)
    assert first.status_code == 202 and first.json() == {"status": "queued"}
    assert started.wait(5)  # the first run is executing
    assert client.post("/training-runs", headers=headers).json() == {"status": "queued"}
    assert client.post("/training-runs", headers=headers).json() == {"status": "already_queued"}
    assert runs[0].import_id == "imp-1"


def test_missing_settings_stop_the_service(monkeypatch):
    monkeypatch.delenv("SES_TOKEN_PROCESSING", raising=False)
    monkeypatch.setenv("BACKEND_API_URL", "http://backend-api/v1")
    monkeypatch.setenv("SES_TOKEN_TRAINING", "test-training")
    with pytest.raises(RuntimeError, match="SES_TOKEN_PROCESSING"):
        with TestClient(training_orchestrator.app):
            pass
