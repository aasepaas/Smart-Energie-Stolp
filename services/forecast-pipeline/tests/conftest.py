"""Shared fixtures: fake weather, a local MLflow (SQLite) with a small production model,
and a fake Backend API.

All data is invented (ses_common.testing); nothing needs internet, a database or a server.
"""

import mlflow
import pytest
from lightgbm import LGBMRegressor
from mlflow.tracking import MlflowClient

from forecast_pipeline.config import Settings
from ses_common.backend_client import BackendClient
from ses_common.features import (FEATURES, TARGETS, add_calendar, add_profile, add_weather,
                                 make_profile, weather_history)
from ses_common.forecast_model import QUANTILES, log_model, to_model_input
from ses_common.testing import FakeBackend, fake_readings, use_fake_weather

TOKEN = "test-forecast"
METERS = ["KV01", "KV02", "GV01"]
PARTICIPANT_A = "00000000-0000-0000-0000-00000000000a"
PARTICIPANT_B = "00000000-0000-0000-0000-00000000000b"


@pytest.fixture
def settings(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)  # MLflow puts its artifacts in ./mlruns
    monkeypatch.setenv("MLFLOW_DISABLE_AGENT_HINT", "1")
    use_fake_weather(monkeypatch)
    return Settings(backend_api_url="http://backend-api/v1", backend_token=TOKEN,
                    mlflow_tracking_uri=f"sqlite:///{tmp_path}/mlflow.db")


def register_model(settings: Settings, tmp_path, alias: str | None = "production") -> str:
    """Trains a small model on invented data, registers it like the training pipeline does
    and gives it the alias. Returns the version."""
    mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
    df = add_calendar(fake_readings(METERS, "2026-05-01", 30))
    df = add_weather(df, weather_history(df["ts"].min(), df["ts"].max(), tmp_path / "weather"))
    profile = make_profile(df)
    df = add_profile(df, profile)
    X = to_model_input(df, METERS)
    boosters = {}
    for target in TARGETS:
        for q, a in QUANTILES.items():
            boosters[(target, q)] = LGBMRegressor(objective="quantile", alpha=a, n_estimators=30,
                                                  verbose=-1).fit(X, df[target]).booster_
    meta = {"features": FEATURES, "meters": METERS, "data_until": df["ts"].max().isoformat()}
    with mlflow.start_run():
        info = log_model(boosters, profile, meta, settings.model_name)
    version = str(info.registered_model_version)
    client = MlflowClient(settings.mlflow_tracking_uri)
    client.set_model_version_tag(settings.model_name, version, "data_until", meta["data_until"])
    if alias:
        client.set_registered_model_alias(settings.model_name, alias, version)
    return version


@pytest.fixture
def production_model(settings, tmp_path):
    return register_model(settings, tmp_path)


@pytest.fixture
def make_backend():
    """make_backend(meters) -> (FakeBackend, BackendClient); meters: {meter: participant or None}."""
    def make(meters: dict[str, str | None]):
        backend = FakeBackend(TOKEN, meters=[{"meter_reference": m, "participant_id": p}
                                             for m, p in meters.items()])
        return backend, BackendClient("http://backend-api/v1", TOKEN, transport=backend.transport)
    return make
