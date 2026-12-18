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
    # No price API: a test that wants prices passes a client with a fake transport
    return Settings(backend_api_url="http://backend-api/v1", backend_token=TOKEN,
                    mlflow_tracking_uri=f"sqlite:///{tmp_path}/mlflow.db", price_api_url="",
                    price_fallback_url="", price_retry_seconds=0)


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
    """make_backend(meters, appliances) -> (FakeBackend, BackendClient);
    meters: {meter: participant or None}, appliances: rows like GET /v1/appliances."""
    def make(meters: dict[str, str | None], appliances: list[dict] | None = None):
        backend = FakeBackend(TOKEN, meters=[{"meter_reference": m, "participant_id": p}
                                             for m, p in meters.items()],
                              appliances=appliances)
        return backend, BackendClient("http://backend-api/v1", TOKEN, transport=backend.transport)
    return make


def fake_price_api(prices_per_hour: dict[int, float] | None = None, step_minutes: int = 15,
                   status: int = 200):
    """httpx transport that answers like the Energy-Charts price API, for any requested day.

    prices_per_hour: EUR/MWh per local hour (default 100); every quarter of that hour gets it.
    """
    import httpx
    import pandas as pd

    from ses_common.features import TZ, quarters_of_day

    def handle(request: httpx.Request) -> httpx.Response:
        if status != 200:
            return httpx.Response(status, text="error")
        day = pd.Timestamp(request.url.params["start"]).date()
        ts = quarters_of_day(day)[:: step_minutes // 15]
        hours = ts.tz_convert(TZ).hour
        price = [(prices_per_hour or {}).get(h, 100.0) for h in hours]
        return httpx.Response(200, json={"license_info": "test", "unix_seconds":
                                         [int(t.timestamp()) for t in ts],
                                         "price": price, "unit": "EUR / MWh", "deprecated": False})
    return httpx.MockTransport(handle)


def fake_energyzero_api(prices_per_hour: dict[int, float] | None = None, status: int = 200):
    """httpx transport that answers like EnergyZero (public/v1/prices), in EUR/kWh."""
    import httpx
    import pandas as pd

    from ses_common.features import TZ, quarters_of_day

    def handle(request: httpx.Request) -> httpx.Response:
        if status != 200:
            return httpx.Response(status, text="error")
        day = pd.Timestamp(pd.to_datetime(request.url.params["date"], format="%d-%m-%Y")).date()
        ts = quarters_of_day(day)
        hours = ts.tz_convert(TZ).hour
        base = [{"start": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                 "end": (t + pd.Timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                 "price": {"value": (prices_per_hour or {}).get(h, 0.10)}}
                for t, h in zip(ts, hours)]
        return httpx.Response(200, json={"base": base, "all_in_with_vat": []})
    return httpx.MockTransport(handle)
