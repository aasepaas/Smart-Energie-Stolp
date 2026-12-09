"""Model evaluator (component 'Model evaluator' in C4 3.4).

Scores a candidate on a hold-out period, compares it with the production model,
logs the run and registers the new model version in the model registry (MLflow).
The version gets the alias "production" only when it passes all checks:

1. it is better than the baseline (the meter profile) for both targets;
2. the P10-P90 band covers a plausible share of the actual values (MIN/MAX_COVERAGE);
3. its pinball loss is at most PROMOTION_TOLERANCE worse than production for both targets.

The comparison with production is only fair on data the production model has never
seen. The hold-out therefore starts after the last quarter the production model was
trained on (tag data_until). With fewer than MIN_HOLDOUT_DAYS of such new data the
candidate is still registered, but not promoted; an administrator can promote it by
hand in the MLflow UI.
"""

import logging
from dataclasses import dataclass
from typing import Any

import mlflow
import numpy as np
import pandas as pd
from mlflow import MlflowClient
from mlflow.exceptions import MlflowException

from ses_common.features import TARGETS
from ses_common.forecast_model import (INPUT_COLUMNS, OUTPUT_COLUMNS, QUANTILES, Boosters,
                                       log_model, predict_quantiles, to_model_input)

from .config import Settings

log = logging.getLogger(__name__)

QUARTER = pd.Timedelta(minutes=15)


@dataclass
class ProductionModel:
    version: str
    data_until: pd.Timestamp | None
    model: Any | None          # MLflow pyfunc model, None when it could not be loaded
    problem: str | None = None


@dataclass
class Holdout:
    start: pd.Timestamp
    comparable: bool           # False: production has seen (part of) this period
    note: str = ""


# ---------- production model ----------

def load_production(settings: Settings) -> ProductionModel | None:
    """The version with the production alias, or None when there is none yet."""
    mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
    client = MlflowClient(settings.mlflow_tracking_uri)
    try:
        version = client.get_model_version_by_alias(settings.model_name, settings.production_alias)
    except MlflowException as exc:
        log.info("No %s model yet (%s)", settings.production_alias, exc.error_code)
        return None
    tag = version.tags.get("data_until")
    data_until = pd.Timestamp(tag).tz_convert("UTC") if tag else None
    try:
        model = mlflow.pyfunc.load_model(f"models:/{settings.model_name}/{version.version}")
    except Exception as exc:  # also ModelMismatch: trained with other features
        log.warning("Production version %s cannot be loaded: %s", version.version, exc)
        return ProductionModel(str(version.version), data_until, None, str(exc)[:200])
    return ProductionModel(str(version.version), data_until, model)


def choose_holdout(data_end: pd.Timestamp, settings: Settings,
                   production: ProductionModel | None) -> Holdout:
    default = data_end.normalize() - pd.Timedelta(days=settings.holdout_days)
    if production is None or production.model is None:
        return Holdout(default, True)
    if production.data_until is None:
        return Holdout(default, True, f"production version {production.version} has no data_until "
                                      "tag and may have seen part of the hold-out")
    start = max(default, production.data_until + QUARTER)
    days = (data_end + QUARTER - start) / pd.Timedelta(days=1)
    if days < settings.min_holdout_days:
        return Holdout(default, False, f"only {days:.1f} days of data newer than production "
                                       f"version {production.version} (minimum "
                                       f"{settings.min_holdout_days})")
    return Holdout(start, True)


# ---------- scoring ----------

def pinball_loss(y: np.ndarray, q: np.ndarray, alpha: float) -> float:
    diff = y - q
    return float(np.mean(np.maximum(alpha * diff, (alpha - 1) * diff)))


def predict_candidate(boosters: Boosters, holdout: pd.DataFrame, meters: list[str]) -> pd.DataFrame:
    preds = predict_quantiles(boosters, to_model_input(holdout, meters))
    columns = {}
    for target in TARGETS:
        for i, q in enumerate(QUANTILES):
            columns[f"{target.removesuffix('_kwh')}_{q}"] = preds[target][:, i]
    return pd.DataFrame(columns)


def predict_production(production: ProductionModel, holdout: pd.DataFrame) -> pd.DataFrame:
    out = production.model.predict(holdout[INPUT_COLUMNS].reset_index(drop=True))
    return out[OUTPUT_COLUMNS].reset_index(drop=True)


def score(holdout: pd.DataFrame, predictions: pd.DataFrame, baseline: dict[str, np.ndarray]) -> dict:
    """Per target: MAE of P50, mean pinball loss of P10/P50/P90, coverage, baseline and gain."""
    metrics = {}
    for target in TARGETS:
        prefix = target.removesuffix("_kwh")
        y = holdout[target].to_numpy()
        p10, p50, p90 = (predictions[f"{prefix}_{q}"].to_numpy() for q in QUANTILES)
        mae = float(np.mean(np.abs(p50 - y)))
        mae_base = float(np.mean(np.abs(baseline[target] - y)))
        metrics[f"{target}_mae_p50"] = mae
        metrics[f"{target}_pinball"] = float(np.mean(
            [pinball_loss(y, p, a) for p, a in zip((p10, p50, p90), QUANTILES.values())]))
        metrics[f"{target}_coverage_p10_p90"] = float(np.mean((y >= p10) & (y <= p90)))
        metrics[f"{target}_mae_baseline"] = mae_base
        metrics[f"{target}_improvement"] = 1 - mae / mae_base if mae_base else 0.0
    return metrics


def decide(candidate: dict, production_scores: dict | None, production: ProductionModel | None,
           holdout: Holdout, settings: Settings) -> tuple[bool, str]:
    for target in TARGETS:
        if candidate[f"{target}_improvement"] <= 0:
            return False, f"{target}: not better than the baseline"
        coverage = candidate[f"{target}_coverage_p10_p90"]
        if not settings.min_coverage <= coverage <= settings.max_coverage:
            return False, (f"{target}: P10-P90 coverage {coverage:.0%} outside "
                           f"{settings.min_coverage:.0%}-{settings.max_coverage:.0%}")
    if production is None:
        return True, "first model; better than the baseline with plausible coverage"
    if production.model is None:
        return True, (f"production version {production.version} cannot be loaded; "
                      "candidate passes the checks")
    if not holdout.comparable or production_scores is None:
        return False, f"no fair comparison with production: {holdout.note}"
    for target in TARGETS:
        cand, prod = candidate[f"{target}_pinball"], production_scores[f"{target}_pinball"]
        if cand > prod * (1 + settings.promotion_tolerance):
            return False, (f"{target}: pinball loss {cand:.4f} worse than production "
                           f"version {production.version} ({prod:.4f})")
    return True, f"at least as good as production version {production.version} on the hold-out"


# ---------- logging and registering ----------

def record(settings: Settings, *, boosters: Boosters, profile: pd.DataFrame, meta: dict,
           params: dict, metrics: dict, tags: dict, promote: bool) -> tuple[str, str]:
    """Logs the run, registers the final model as a new version and promotes it if allowed.

    Returns (model version, run id).
    """
    mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
    mlflow.set_experiment(settings.experiment_name)
    with mlflow.start_run(run_name=f"training-{meta['data_until'][:10]}") as run:
        mlflow.log_params(params)
        mlflow.log_metrics(metrics)
        mlflow.set_tags({**tags, "promoted": str(promote).lower()})
        info = log_model(boosters, profile, meta, settings.model_name)
    version = str(info.registered_model_version)

    client = MlflowClient(settings.mlflow_tracking_uri)
    version_tags = {"data_from": meta["data_from"], "data_until": meta["data_until"],
                    "holdout_start": meta["holdout_start"], "promoted": str(promote).lower(),
                    "decision": tags["decision"]}
    for target in TARGETS:
        for name in ("mae_p50", "pinball", "coverage_p10_p90", "improvement"):
            key = f"candidate_{target}_{name}"
            version_tags[key] = f"{metrics[key]:.4f}"
    for key, value in version_tags.items():
        client.set_model_version_tag(settings.model_name, version, key, value)
    if promote:
        client.set_registered_model_alias(settings.model_name, settings.production_alias, version)
    return version, run.info.run_id
