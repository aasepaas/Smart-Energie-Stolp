"""Tests for ses-common: weather alignment, features, Backend client and the MLflow model."""

from datetime import date

import mlflow
import numpy as np
import pandas as pd
import pytest

from ses_common import weather
from ses_common.backend_client import BackendClient, BackendError
from ses_common.features import (FEATURES, WeatherError, add_calendar, add_profile, add_weather,
                                 make_profile, quarters_of_day, to_quarters, weather_forecast,
                                 weather_history)
from ses_common.forecast_model import OUTPUT_COLUMNS, log_model
from ses_common.testing import FakeBackend, fake_readings, fake_weather, use_fake_weather

TOKEN = "test-token"


# ---------- weather and time ----------

def test_radiation_belongs_to_the_quarter_that_starts_at_ts(monkeypatch):
    use_fake_weather(monkeypatch)
    rows = weather.fetch_quarters("https://example.test", date(2026, 6, 1), date(2026, 6, 1))
    by_time = {r["time"].strftime("%H:%M"): r for r in rows}
    raw = fake_weather(pd.date_range("2026-06-01", periods=96, freq="15min"))
    raw = raw.set_index(raw["ts"].dt.strftime("%H:%M"))
    # Radiation of 12:15 (mean 12:00-12:15) belongs to the quarter that starts at 12:00
    assert by_time["12:00"]["shortwave_radiation"] == raw.loc["12:15", "shortwave_radiation"]
    # Temperature is an instantaneous value and is not shifted
    assert by_time["12:00"]["temperature_2m"] == raw.loc["12:00", "temperature_2m"]


@pytest.mark.parametrize("day, quarters", [(date(2026, 3, 29), 92), (date(2026, 10, 25), 100),
                                           (date(2026, 11, 30), 96)])
def test_quarters_of_day_follow_daylight_saving_time(day, quarters):
    q = quarters_of_day(day)
    assert len(q) == quarters
    assert q[0].tz_convert("Europe/Amsterdam").hour == 0


def test_calendar_uses_local_time():
    df = add_calendar(pd.DataFrame({"ts": pd.to_datetime(["2026-12-24 23:00", "2026-07-01 10:00"],
                                                         utc=True)}))
    # 23:00 UTC on 24 December is 00:00 on Christmas day in the Netherlands
    assert df.loc[0, "quarter_of_day"] == 0
    assert df.loc[0, "is_holiday"] == 1
    assert df.loc[1, "quarter_of_day"] == 48  # 12:00 summer time


def test_one_missing_quarter_is_filled_more_is_an_error():
    ts = pd.date_range("2026-06-01", periods=8, freq="15min", tz="UTC")
    w = pd.DataFrame({"ts": ts, "temperature_2m": np.arange(8.0), "shortwave_radiation": 100.0})
    one = w.drop(index=3)
    assert to_quarters(one, ts).loc[3, "temperature_2m"] == 3.0
    with pytest.raises(WeatherError):
        to_quarters(w.drop(index=[3, 4]), ts)


def test_weather_history_is_cached(monkeypatch, tmp_path):
    calls = []
    use_fake_weather(monkeypatch)
    real = weather.urlopen
    monkeypatch.setattr(weather, "urlopen", lambda url, timeout=None: calls.append(url) or real(url))
    start, end = pd.Timestamp("2026-06-01", tz="UTC"), pd.Timestamp("2026-06-03", tz="UTC")
    first = weather_history(start, end, tmp_path)
    second = weather_history(start, end, tmp_path)
    assert len(calls) == 1
    pd.testing.assert_frame_equal(first, second)


def test_no_weather_is_an_error(monkeypatch):
    def offline(url, timeout=None):
        raise weather.URLError("offline")
    monkeypatch.setattr(weather, "urlopen", offline)
    with pytest.raises(WeatherError):
        weather_forecast(quarters_of_day(date(2026, 12, 1)))


# ---------- Backend client ----------

def test_readings_are_fetched_in_chunks_and_converted():
    readings = fake_readings(["KV01"], "2026-06-01", 30)
    backend = FakeBackend(TOKEN, readings=readings)
    client = BackendClient("http://api/v1", TOKEN, transport=backend.transport)
    df = client.list_readings(pd.Timestamp("2026-06-01", tz="UTC"), pd.Timestamp("2026-07-01", tz="UTC"))
    assert len(df) == len(readings)
    assert df["to_grid_kwh"].dtype == float
    assert backend.requests.count(("GET", "/readings")) == 3  # 30 days in chunks of 14 days


def test_wrong_token_gives_backend_error():
    backend = FakeBackend(TOKEN)
    client = BackendClient("http://api/v1", "wrong", transport=backend.transport)
    with pytest.raises(BackendError) as exc:
        client.list_meters()
    assert exc.value.status_code == 401


# ---------- the MLflow model ----------

def test_model_roundtrip_through_mlflow(monkeypatch, tmp_path):
    from lightgbm import LGBMRegressor
    from ses_common.forecast_model import QUANTILES, to_model_input

    use_fake_weather(monkeypatch)
    monkeypatch.chdir(tmp_path)
    mlflow.set_tracking_uri(f"sqlite:///{tmp_path}/mlflow.db")
    meters = ["KV01", "KV02"]
    df = add_calendar(fake_readings(meters, "2026-06-01", 20))
    df = add_weather(df, weather_history(df["ts"].min(), df["ts"].max(), tmp_path))
    profile = make_profile(df)
    df = add_profile(df, profile)
    X = to_model_input(df, meters)
    boosters = {}
    for target in ["to_grid_kwh", "from_grid_kwh"]:
        for q, alpha in QUANTILES.items():
            m = LGBMRegressor(objective="quantile", alpha=alpha, n_estimators=20, verbose=-1)
            boosters[(target, q)] = m.fit(X, df[target]).booster_

    with mlflow.start_run():
        info = log_model(boosters, profile, {"features": FEATURES, "meters": meters}, "test-model")
    model = mlflow.pyfunc.load_model(f"models:/test-model/{info.registered_model_version}")
    quarters = df[["meter_reference", "ts", "temperature_2m", "shortwave_radiation"]].head(200)
    out = model.predict(quarters)
    assert list(out.columns) == ["meter_reference", "ts", *OUTPUT_COLUMNS]
    assert (out["to_grid_p10"] <= out["to_grid_p50"]).all()
    assert (out["to_grid_p50"] <= out["to_grid_p90"]).all()
    assert (out[OUTPUT_COLUMNS] >= 0).all().all()
