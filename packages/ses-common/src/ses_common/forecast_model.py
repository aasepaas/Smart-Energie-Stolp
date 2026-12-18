"""The forecast model as an MLflow model: one registered model holds all six boosters.

Per target (feed-in to_grid_kwh, consumption from_grid_kwh) and per quantile (P10, P50,
P90) there is one LightGBM booster. MLflow stores the six boosters, the meter profile
and meta.json together as one "pyfunc" model, so the forecast pipeline loads it with:

    model = mlflow.pyfunc.load_model("models:/ses-forecast@production")
    forecast = model.predict(quarters)

quarters: table with meter_reference, ts (UTC) and the weather variables (INPUT_COLUMNS).
Result:   per meter and quarter the columns in OUTPUT_COLUMNS, in kWh.
"""

import json
import tempfile
from pathlib import Path

import lightgbm as lgb
import mlflow
import numpy as np
import pandas as pd

from .features import FEATURES, TARGETS, add_calendar, add_profile
from .weather import WEATHER_VARS

QUANTILES = {"p10": 0.1, "p50": 0.5, "p90": 0.9}
INPUT_COLUMNS = ["meter_reference", "ts", *WEATHER_VARS]
OUTPUT_COLUMNS = [f"{t.removesuffix('_kwh')}_{q}" for t in TARGETS for q in QUANTILES]

Boosters = dict[tuple[str, str], lgb.Booster]


class ModelMismatch(RuntimeError):
    """The model was trained with other features than this version of ses-common builds."""


def to_model_input(df: pd.DataFrame, meters: list[str]) -> pd.DataFrame:
    """Features in a fixed order, with the same meter categories as during training."""
    X = df[FEATURES].copy()
    m = X["meter_reference"].astype(str)
    # A meter that was not in the training data becomes an unknown (empty) category
    X["meter_reference"] = pd.Categorical(m.where(m.isin(meters)), categories=meters)
    return X


def predict_quantiles(boosters: Boosters, X: pd.DataFrame) -> dict[str, np.ndarray]:
    """Per target an array (rows x 3) with P10, P50, P90: never negative, P10 <= P50 <= P90."""
    out = {}
    for target in TARGETS:
        preds = np.column_stack([boosters[(target, q)].predict(X) for q in QUANTILES])
        out[target] = np.sort(np.clip(preds, 0, None), axis=1)
    return out


def predict_frame(boosters: Boosters, profile: pd.DataFrame, meters: list[str],
                  quarters: pd.DataFrame) -> pd.DataFrame:
    """Adds calendar and profile to the quarters and forecasts P10/P50/P90 per target."""
    missing = [c for c in INPUT_COLUMNS if c not in quarters.columns]
    if missing:
        raise ValueError(f"Columns are missing: {', '.join(missing)}")
    df = quarters[INPUT_COLUMNS].copy()
    df["ts"] = pd.to_datetime(df["ts"], utc=True)
    df = add_profile(add_calendar(df), profile)
    preds = predict_quantiles(boosters, to_model_input(df, meters))
    result = df[["meter_reference", "ts"]].copy()
    for target in TARGETS:
        for i, q in enumerate(QUANTILES):
            result[f"{target.removesuffix('_kwh')}_{q}"] = preds[target][:, i]
    return result


class SesForecastModel(mlflow.pyfunc.PythonModel):
    """MLflow wrapper around the six boosters, the profile and meta.json."""

    def load_context(self, context):
        artifacts = context.artifacts
        self.meta = json.loads(Path(artifacts["meta"]).read_text())
        if self.meta["features"] != FEATURES:
            raise ModelMismatch("The model was trained with other features than ses-common "
                                "builds now; train a new model")
        self.meters = self.meta["meters"]
        self.profile = pd.read_parquet(artifacts["profile"])
        self.boosters = {(t, q): lgb.Booster(model_file=artifacts[f"{t}_{q}"])
                         for t in TARGETS for q in QUANTILES}

    def predict(self, context, model_input: pd.DataFrame, params=None) -> pd.DataFrame:
        return predict_frame(self.boosters, self.profile, self.meters, model_input)


def log_model(boosters: Boosters, profile: pd.DataFrame, meta: dict, registered_model_name: str):
    """Logs the model in the active MLflow run and registers a new model version."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        artifacts = {}
        for (target, q), booster in boosters.items():
            path = tmp / f"{target}_{q}.txt"
            booster.save_model(str(path))
            artifacts[f"{target}_{q}"] = str(path)
        profile.to_parquet(tmp / "profile.parquet", index=False)
        (tmp / "meta.json").write_text(json.dumps(meta, indent=2, default=str))
        artifacts["profile"] = str(tmp / "profile.parquet")
        artifacts["meta"] = str(tmp / "meta.json")
        return mlflow.pyfunc.log_model(
            name="model",
            # "Models from code": MLflow stores this file with the model instead of a pickle
            python_model=str(Path(__file__).with_name("mlflow_entry.py")),
            artifacts=artifacts,
            # No MLflow signature: predict_frame checks the input columns itself
            signature=False,
            registered_model_name=registered_model_name,
            pip_requirements=["ses-common", "lightgbm", "pandas", "pyarrow", "holidays",
                              "mlflow==3.16.1"],
        )
