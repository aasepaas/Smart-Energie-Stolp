"""A whole training run: fake Backend API, fake weather and a local MLflow registry."""

import pandas as pd
import pytest
from mlflow import MlflowClient

from ses_common.features import WeatherError
from ses_common.testing import fake_readings
from training_pipeline.training_orchestrator import run_training_run

from .conftest import METERS


def production_version(settings) -> str:
    client = MlflowClient(settings.mlflow_tracking_uri)
    return str(client.get_model_version_by_alias(settings.model_name, "production").version)


def test_first_run_registers_and_promotes(settings, make_backend):
    _, client = make_backend()
    result = run_training_run(settings, backend=client)

    assert result["version"] == "1"
    assert result["promoted"], result["reason"]
    assert production_version(settings) == "1"
    for target in ["to_grid_kwh", "from_grid_kwh"]:
        assert result["metrics"][f"candidate_{target}_improvement"] > 0
        assert result["metrics"][f"candidate_{target}_pinball"] > 0

    registry = MlflowClient(settings.mlflow_tracking_uri)
    version = registry.get_model_version(settings.model_name, "1")
    assert version.tags["promoted"] == "true"
    assert pd.Timestamp(version.tags["data_until"]) == pd.Timestamp("2026-07-28 23:45", tz="UTC")
    run = registry.get_run(result["run_id"])
    assert run.data.params["meters"] == "3"
    assert run.data.tags["promoted"] == "true"


def test_run_without_new_data_is_registered_but_not_promoted(settings, make_backend):
    _, client = make_backend()
    run_training_run(settings, backend=client)
    result = run_training_run(settings, backend=client)

    assert result["version"] == "2"
    assert not result["promoted"]
    assert "no fair comparison" in result["reason"]
    assert production_version(settings) == "1"


def test_new_data_is_compared_with_production(settings, make_backend):
    backend, client = make_backend(days=120)
    run_training_run(settings, backend=client)
    backend.readings = fake_readings(METERS, "2026-03-01", 150)  # a new import: 30 more days

    result = run_training_run(settings, backend=client)

    # The hold-out starts right after the last quarter production was trained on
    assert pd.Timestamp(result["holdout_start"]) == pd.Timestamp("2026-06-29 00:00", tz="UTC")
    assert "production_to_grid_kwh_pinball" in result["metrics"]
    assert result["promoted"], result["reason"]
    assert production_version(settings) == "2"


def test_candidate_worse_than_production_is_not_promoted(settings, make_backend):
    backend, client = make_backend(days=120)
    run_training_run(settings, backend=client)
    backend.readings = fake_readings(METERS, "2026-03-01", 150)
    settings.promotion_tolerance = -0.5  # demand a candidate that is 50 % better

    result = run_training_run(settings, backend=client)

    assert not result["promoted"]
    assert "pinball loss" in result["reason"]
    assert production_version(settings) == "1"


def test_excluded_meter_is_not_in_the_model(settings, make_backend):
    _, client = make_backend()
    settings.exclude_meters = ["GV01"]
    result = run_training_run(settings, backend=client)
    run = MlflowClient(settings.mlflow_tracking_uri).get_run(result["run_id"])
    assert run.data.params["meters"] == "2"
    assert run.data.params["exclude_meters"] == "GV01"


def test_no_weather_means_no_training(settings, make_backend, monkeypatch):
    from ses_common import weather

    def offline(url, timeout=None):
        raise weather.URLError("offline")

    monkeypatch.setattr(weather, "urlopen", offline)
    _, client = make_backend()
    with pytest.raises(WeatherError):
        run_training_run(settings, backend=client)
    assert MlflowClient(settings.mlflow_tracking_uri).search_registered_models() == []


def test_unknown_production_model_is_replaced(settings, make_backend, monkeypatch):
    """A production version that cannot be loaded (e.g. other features) does not block training."""
    from training_pipeline import model_evaluator

    _, client = make_backend()
    run_training_run(settings, backend=client)
    original = model_evaluator.load_production

    def broken(s):
        production = original(s)
        production.model, production.problem = None, "trained with other features"
        return production

    monkeypatch.setattr(model_evaluator, "load_production", broken)
    result = run_training_run(settings, backend=client)
    assert result["promoted"], result["reason"]
    assert "cannot be loaded" in result["reason"]
