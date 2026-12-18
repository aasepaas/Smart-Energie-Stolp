"""A forecast run from model to stored forecasts, with a local MLflow and a fake Backend API."""

import json
from datetime import date, datetime
from urllib.error import URLError

import pandas as pd
import pytest

from conftest import PARTICIPANT_A, PARTICIPANT_B, fake_price_api, register_model
from forecast_pipeline import __main__ as cli
from forecast_pipeline import forecaster, scheduler
from forecast_pipeline.model_loader import NoProductionModel
from forecast_pipeline.price_client import PriceClient
from forecast_pipeline.scheduler import ZONE, run_forecast_run
from ses_common import weather
from ses_common.features import TZ, WeatherError
from ses_common.forecast_model import OUTPUT_COLUMNS

DAY = date(2026, 6, 15)


def test_forecast_is_stored_per_participant(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A, "KV02": PARTICIPANT_A,
                                    "GV01": PARTICIPANT_B})
    run = run_forecast_run(settings, day=DAY, backend=client)

    rows = backend.forecasts
    assert len(rows) == 2 * 96 == run.summary["rows_written"]
    assert {r["participant_id"] for r in rows} == {PARTICIPANT_A, PARTICIPANT_B}
    assert {r["model_version"] for r in rows} == {"ses-forecast/1"}
    assert {r["run_date"] for r in rows} == {datetime.now(ZONE).date().isoformat()}
    for r in rows:
        assert 0 <= r["to_grid_p10"] <= r["to_grid_p50"] <= r["to_grid_p90"]
        assert 0 <= r["from_grid_p10"] <= r["from_grid_p50"] <= r["from_grid_p90"]

    # Participant A has two meters: its forecast is the sum of both
    first = run.per_meter[run.per_meter["ts"] == run.per_meter["ts"].min()].set_index("meter_reference")
    row = next(r for r in rows if r["participant_id"] == PARTICIPANT_A
               and pd.Timestamp(r["ts"]) == run.per_meter["ts"].min())
    assert row["from_grid_p50"] == pytest.approx(
        first.loc["KV01", "from_grid_p50"] + first.loc["KV02", "from_grid_p50"], abs=0.001)


def test_forecast_covers_the_whole_local_day(settings, production_model, make_backend):
    _, client = make_backend({"KV01": PARTICIPANT_A})
    run = run_forecast_run(settings, day=DAY, store=False, backend=client)
    local = run.per_meter["ts"].dt.tz_convert("Europe/Amsterdam")
    assert local.min() == pd.Timestamp("2026-06-15 00:00", tz="Europe/Amsterdam")
    assert local.max() == pd.Timestamp("2026-06-15 23:45", tz="Europe/Amsterdam")
    assert len(run.per_meter) == 3 * 96  # every meter the model knows


def test_daylight_saving_day_has_100_quarters(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    run = run_forecast_run(settings, day=date(2026, 10, 25), backend=client)
    assert run.summary["quarters"] == 100
    assert len(backend.forecasts) == 100


def test_unlinked_and_new_meters_are_reported(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A, "KV02": None, "KV99": PARTICIPANT_B})
    run = run_forecast_run(settings, day=DAY, backend=client)
    # Only KV01 is linked and known to the model; KV99 is new and not in the model yet
    assert {r["participant_id"] for r in backend.forecasts} == {PARTICIPANT_A}
    assert run.summary["unlinked_meters"] == ["GV01", "KV02"]
    assert run.summary["meters_not_in_model"] == ["KV99"]
    # The community forecast still uses every meter of the model
    assert set(run.per_meter["meter_reference"]) == {"KV01", "KV02", "GV01"}


def test_dry_run_stores_nothing(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    run = run_forecast_run(settings, day=DAY, store=False, backend=client)
    assert ("POST", "/forecasts") not in backend.requests
    assert run.summary["rows_written"] == 0
    assert run.summary["participants"] == 1


def test_newly_promoted_version_is_used_on_the_next_run(settings, tmp_path, make_backend):
    register_model(settings, tmp_path)            # version 1, production
    register_model(settings, tmp_path)            # version 2, alias moves to it
    _, client = make_backend({"KV01": PARTICIPANT_A})
    run = run_forecast_run(settings, day=DAY, store=False, backend=client)
    assert run.summary["model_version"] == "ses-forecast/2"


def test_without_production_model_nothing_happens(settings, tmp_path, make_backend):
    register_model(settings, tmp_path, alias=None)  # registered, but never promoted
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    with pytest.raises(NoProductionModel):
        run_forecast_run(settings, day=DAY, backend=client)
    assert backend.requests == []


def test_without_weather_nothing_is_stored(settings, production_model, make_backend, monkeypatch):
    def offline(url, timeout=None):
        raise URLError("no internet")
    monkeypatch.setattr(weather, "urlopen", offline)
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    with pytest.raises(WeatherError):
        run_forecast_run(settings, day=DAY, backend=client)
    assert ("POST", "/forecasts") not in backend.requests


def test_summary_finds_the_best_surplus_window():
    ts = pd.date_range("2026-06-15 00:00", periods=96, freq="15min", tz="Europe/Amsterdam")
    total = pd.DataFrame({"ts": ts.tz_convert("UTC"), **{c: 0.0 for c in OUTPUT_COLUMNS}})
    total.loc[48:55, "to_grid_p50"] = 2.0       # 12:00-14:00: 2 kWh feed-in per quarter
    total["from_grid_p50"] = 0.5
    total["surplus_p50"] = total["to_grid_p50"] - total["from_grid_p50"]
    s = forecaster.summarise(total)
    assert s["surplus_quarters"] == 8
    assert s["best_window"] == {"start": "12:00", "end": "14:00", "surplus_p50_kwh": 12.0}
    assert s["to_grid_p50_kwh"] == 16.0 and s["from_grid_p50_kwh"] == 48.0


def test_no_surplus_means_no_window():
    ts = pd.date_range("2026-12-15", periods=96, freq="15min", tz="UTC")
    total = pd.DataFrame({"ts": ts, **{c: 0.0 for c in OUTPUT_COLUMNS}})
    total["from_grid_p50"] = 1.0
    total["surplus_p50"] = total["to_grid_p50"] - total["from_grid_p50"]
    assert forecaster.summarise(total)["best_window"] is None


# ---------- advice ----------

# Rows like GET /v1/appliances. The washing machines use 0.5 kW for 2 hours = 1 kWh.
APPLIANCES = [
    {"id": "wm-a", "participant_id": PARTICIPANT_A, "category": "washing_machine",
     "name": "Wasmachine", "power_kw": "0.50", "earliest_start": "09:00:00",
     "latest_end": "17:00:00", "min_run_minutes": 120},
    {"id": "car-a", "participant_id": PARTICIPANT_A, "category": "transport",
     "name": "Elektrische auto", "power_kw": "3.70", "earliest_start": "08:00:00",
     "latest_end": "18:00:00", "min_run_minutes": 180},
    {"id": "wm-b", "participant_id": PARTICIPANT_B, "category": "washing_machine",
     "name": "Wasmachine", "power_kw": "0.50", "earliest_start": "09:00:00",
     "latest_end": "17:00:00", "min_run_minutes": 120},
]


def price_client(**kwargs) -> PriceClient:
    return PriceClient("https://prices.test", transport=fake_price_api(**kwargs))


def test_advice_is_made_within_the_comfort_window_and_stored(settings, production_model,
                                                             make_backend):
    settings.surplus_quantile = "p50"
    backend, client = make_backend({"KV01": PARTICIPANT_A, "GV01": PARTICIPANT_B}, APPLIANCES)
    run = run_forecast_run(settings, day=DAY, backend=client, prices=price_client())

    assert len(backend.prices) == 96 == run.summary["prices"]["rows_written"]
    (stored,) = backend.advice_days
    assert stored["advice_date"] == "2026-06-15"
    assert len(stored["items"]) == run.summary["advice"]["advice"] == len(run.advice) > 0
    windows = {a["id"]: (a["earliest_start"][:5], a["latest_end"][:5]) for a in APPLIANCES}
    for a in run.advice:
        start, end = windows[a.plan.appliance.id]
        assert f"{a.plan.start.tz_convert(TZ):%H:%M}" >= start
        assert f"{a.plan.end.tz_convert(TZ):%H:%M}" <= end
    ranks = {}
    for item in stored["items"]:
        ranks.setdefault(item["participant_id"], []).append(item["rank"])
    assert all(r == list(range(1, len(r) + 1)) for r in ranks.values())
    assert {item["appliance_id"] for item in stored["items"]} <= {"wm-a", "car-a", "wm-b"}


def test_without_prices_the_advice_only_looks_at_the_surplus(settings, production_model,
                                                             make_backend):
    settings.surplus_quantile = "p50"
    backend, client = make_backend({"KV01": PARTICIPANT_A}, APPLIANCES)
    run = run_forecast_run(settings, day=DAY, backend=client, prices=price_client(status=503))
    assert run.summary["prices"] is None
    assert ("PUT", "/energy-prices") not in backend.requests
    assert run.advice and all(a.plan.cost_eur is None for a in run.advice)


def test_second_price_api_when_the_first_is_down(settings, production_model, make_backend):
    from conftest import fake_energyzero_api
    from forecast_pipeline.price_client import EnergyZeroClient
    backend, client = make_backend({"KV01": PARTICIPANT_A}, APPLIANCES)
    sources = [price_client(status=503),
               EnergyZeroClient("https://energyzero.test", transport=fake_energyzero_api())]
    run = run_forecast_run(settings, day=DAY, backend=client, prices=sources)
    assert run.summary["prices"]["source"] == "energyzero"
    assert len(backend.prices) == 96 and run.advice


def test_prices_from_the_database_when_no_api_works(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A}, APPLIANCES)
    run_forecast_run(settings, day=DAY, backend=client, prices=price_client())   # stores prices
    puts = backend.requests.count(("PUT", "/energy-prices"))
    run = run_forecast_run(settings, day=DAY, backend=client, prices=price_client(status=503))
    assert run.summary["prices"]["source"] == "database" and run.summary["prices"]["quarters"] == 96
    assert backend.requests.count(("PUT", "/energy-prices")) == puts   # not written again
    assert run.advice and all(a.plan.cost_eur is not None for a in run.advice)


def test_dry_run_stores_no_prices_and_no_advice(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A}, APPLIANCES)
    run = run_forecast_run(settings, day=DAY, store=False, backend=client, prices=price_client())
    assert ("PUT", "/energy-prices") not in backend.requests
    assert ("PUT", "/advice") not in backend.requests
    assert run.summary["prices"]["quarters"] == 96 and run.summary["advice"]["rows_written"] == 0


def test_no_appliances_means_no_advice(settings, production_model, make_backend):
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    run = run_forecast_run(settings, day=DAY, backend=client)
    assert run.advice == [] and ("PUT", "/advice") not in backend.requests


def test_unreadable_appliance_is_skipped(settings, production_model, make_backend):
    broken = {"id": "x", "participant_id": PARTICIPANT_A, "category": "other", "name": "Pomp",
              "power_kw": "1.0", "earliest_start": "09:00", "latest_end": "17:00"}   # no run time
    backend, client = make_backend({"KV01": PARTICIPANT_A}, [broken, APPLIANCES[0]])
    run = run_forecast_run(settings, day=DAY, store=False, backend=client, prices=price_client())
    assert run.summary["advice"]["appliances"] == 1


# ---------- command line ----------

def test_command_line_prints_summary_and_writes_csv(settings, production_model, make_backend,
                                                    monkeypatch, tmp_path, capsys):
    backend, client = make_backend({"KV01": PARTICIPANT_A})
    monkeypatch.setattr(cli.Settings, "from_env", lambda: settings)
    monkeypatch.setattr(scheduler, "BackendClient", lambda *args, **kwargs: client)
    csv = tmp_path / "forecast.csv"
    cli.main(["--day", "2026-06-15", "--dry-run", "--csv", str(csv)])

    summary = json.loads(capsys.readouterr().out)
    assert summary["day"] == "2026-06-15" and summary["stored"] is False
    out = pd.read_csv(csv)
    assert list(out.columns[:3]) == ["meter_reference", "ts", "ts_nl"]
    assert len(out) == 3 * 96
    assert out["ts_nl"].iloc[0] == "2026-06-15 00:00"


def test_command_line_fails_without_production_model(settings, monkeypatch):
    monkeypatch.setattr(cli.Settings, "from_env", lambda: settings)
    with pytest.raises(SystemExit) as exc:
        cli.main(["--day", "2026-06-15"])
    assert exc.value.code == 1


def test_command_line_writes_advice_csv(settings, production_model, make_backend, monkeypatch,
                                        tmp_path, capsys):
    settings.surplus_quantile = "p50"
    _, client = make_backend({"KV01": PARTICIPANT_A}, APPLIANCES)
    monkeypatch.setattr(cli.Settings, "from_env", lambda: settings)
    monkeypatch.setattr(scheduler, "BackendClient", lambda *args, **kwargs: client)
    csv = tmp_path / "advice.csv"
    cli.main(["--day", "2026-06-15", "--dry-run", "--advice-csv", str(csv)])

    summary = json.loads(capsys.readouterr().out)
    out = pd.read_csv(csv)
    assert len(out) == summary["advice"]["advice"] > 0
    assert {"participant_id", "rank", "appliance", "category", "window", "start_nl", "end_nl",
            "impact", "expected_shared_kwh"} <= set(out.columns)
    assert out["start_nl"].str.startswith("2026-06-15").all()
