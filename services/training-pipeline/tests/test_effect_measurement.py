"""Effect measurement: actual consumption in the advised window minus the P50 forecast."""

from datetime import date

import pandas as pd

from ses_common.backend_client import BackendClient
from ses_common.testing import FakeBackend
from training_pipeline.effect_measurement import measure_effects

TOKEN = "test-training"
P1 = "11111111-1111-1111-1111-111111111111"
WINDOW = pd.date_range("2026-06-02 11:00", periods=4, freq="15min", tz="UTC")  # 11:00-12:00


def readings(meters, values):
    return pd.DataFrame([{"meter_reference": m, "ts": ts, "to_grid_kwh": 0.0, "from_grid_kwh": v}
                         for m in meters for ts, v in zip(WINDOW, values)])


def forecast(run_date: str, p50: float):
    return [{"participant_id": P1, "ts": ts.isoformat(), "run_date": run_date,
             "to_grid_p10": "0", "to_grid_p50": "0", "to_grid_p90": "0",
             "from_grid_p10": "0", "from_grid_p50": str(p50), "from_grid_p90": "1",
             "model_version": "ses-forecast/v1"} for ts in WINDOW]


def advice(advice_id: str, measured=None):
    return {"id": advice_id, "participant_id": P1, "advice_date": "2026-06-02", "rank": 1,
            "appliance_category": "transport", "suggested_start": WINDOW[0].isoformat(),
            "suggested_end": (WINDOW[-1] + pd.Timedelta(minutes=15)).isoformat(),
            "impact": "high", "expected_shared_kwh": "2.000", "acceptance_probability": None,
            "feedback": None, "measured_effect_kwh": measured}


def client(backend):
    return BackendClient("http://backend-api/v1", TOKEN, transport=backend.transport)


def test_effect_is_actual_minus_p50_of_the_evening_before():
    backend = FakeBackend(
        TOKEN, readings=readings(["KV01", "KV02"], [1.0, 1.0, 0.5, 0.5]),
        meters=[{"meter_reference": "KV01", "participant_id": P1},
                {"meter_reference": "KV02", "participant_id": P1}],
        advice=[advice("a1")],
        # Made on 31 May and on 1 June (the evening before); one on 2 June itself is ignored
        forecasts=forecast("2026-05-31", 9.0) + forecast("2026-06-01", 0.25) + forecast("2026-06-02", 5.0))

    assert measure_effects(client(backend), date(2026, 6, 1), date(2026, 6, 30)) == 1
    # actual: 2 meters x (1 + 1 + 0.5 + 0.5) = 6.0; forecast: 4 x 0.25 = 1.0
    assert backend.advice[0]["measured_effect_kwh"] == "5.0"


def test_incomplete_readings_are_measured_later():
    backend = FakeBackend(
        TOKEN, readings=readings(["KV01"], [1.0, 1.0, 1.0, 1.0]).iloc[:3],
        meters=[{"meter_reference": "KV01", "participant_id": P1}],
        advice=[advice("a1")], forecasts=forecast("2026-06-01", 0.25))
    assert measure_effects(client(backend), date(2026, 6, 1), date(2026, 6, 30)) == 0
    assert backend.advice[0]["measured_effect_kwh"] is None


def test_advice_with_effect_is_skipped():
    backend = FakeBackend(TOKEN, advice=[advice("a1", measured="1.000")])
    assert measure_effects(client(backend), date(2026, 6, 1), date(2026, 6, 30)) == 0
    assert ("GET", "/readings") not in backend.requests
