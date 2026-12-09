"""Shared fixtures: fake weather, a local MLflow (SQLite) and a fake Backend API.

All data is invented (ses_common.testing); nothing needs internet, a database or a server.
"""

import pytest

from ses_common.backend_client import BackendClient
from ses_common.testing import FakeBackend, fake_readings, use_fake_weather
from training_pipeline.config import Settings

TOKEN = "test-training"
METERS = ["KV01", "KV02", "GV01"]


@pytest.fixture
def settings(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)  # MLflow puts its artifacts in ./mlruns
    use_fake_weather(monkeypatch)
    return Settings(backend_api_url="http://backend-api/v1", backend_token=TOKEN,
                    caller_token="test-processing",
                    mlflow_tracking_uri=f"sqlite:///{tmp_path}/mlflow.db",
                    training_start="2026-01-01", holdout_days=30, min_holdout_days=14,
                    weather_cache_dir=tmp_path / "weather")


@pytest.fixture
def make_backend():
    """make_backend(days=..., **fake_backend_kwargs) -> (FakeBackend, BackendClient)."""
    def make(days: int = 150, start: str = "2026-03-01", **kwargs):
        backend = FakeBackend(TOKEN, readings=fake_readings(METERS, start, days), **kwargs)
        return backend, BackendClient("http://backend-api/v1", TOKEN, transport=backend.transport)
    return make
