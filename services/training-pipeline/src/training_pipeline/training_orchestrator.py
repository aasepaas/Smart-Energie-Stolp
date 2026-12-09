"""Training orchestrator (component 'Training orchestrator' in C4 3.4).

    POST /training-runs   Start a training run in the background -> 202.
                          Only the Data processing service calls this, after an import,
                          with `Authorization: Bearer <SES_TOKEN_PROCESSING>`.
                          Optional body: {"import_id", "period_start", "period_end"}.
    GET  /health          Check for Docker, without a token.

A run executes the steps in order:

1. effect measurement: effect of advice in the imported period (or the last
   EFFECT_LOOKBACK_DAYS days); a failure here does not stop the training;
2. feature builder: readings via the Backend API, calendar and historical weather;
3. model evaluator: load the production model and choose the hold-out period;
4. model trainer: train a candidate on the data before the hold-out;
5. model evaluator: score the candidate (and production) on the hold-out, decide;
6. model trainer: train the final model on all data;
7. model evaluator: log the run, register the version, promote it if it passed.

At most one run executes at a time. A trigger during a run queues one more run; further
triggers while one is queued are merged into it, since every run reads all data anyway.

Start:  uvicorn training_pipeline.training_orchestrator:app --host 0.0.0.0 --port 8003
Docs:   http://localhost:8003/docs
"""

import logging
import queue
import secrets
import threading
from contextlib import asynccontextmanager
from datetime import date, timedelta

import pandas as pd
from fastapi import Body, Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import AwareDatetime, BaseModel

from ses_common.backend_client import BackendClient, BackendError
from ses_common.features import FEATURES, TARGETS
from ses_common.forecast_model import QUANTILES
from ses_common.weather import WEATHER_VARS

from . import effect_measurement, feature_builder, model_evaluator, model_trainer
from .config import Settings

log = logging.getLogger("training_pipeline")


class TrainingRunRequest(BaseModel):
    """What was imported; all fields are optional."""

    import_id: str | None = None
    period_start: AwareDatetime | None = None
    period_end: AwareDatetime | None = None


# ---------------------------------------------------------------------------
# One training run
# ---------------------------------------------------------------------------

def _effect_period(request: TrainingRunRequest, settings: Settings) -> tuple[date, date]:
    today = pd.Timestamp.now(tz="UTC").date()
    if request.period_start and request.period_end:
        return request.period_start.date(), request.period_end.date()
    return today - timedelta(days=settings.effect_lookback_days), today


def run_training_run(settings: Settings, request: TrainingRunRequest | None = None,
                     backend: BackendClient | None = None) -> dict:
    request = request or TrainingRunRequest()
    backend = backend or BackendClient(settings.backend_api_url, settings.backend_token,
                                       settings.backend_timeout)

    # 1. Effect measurement
    try:
        effects = effect_measurement.measure_effects(backend, *_effect_period(request, settings))
    except BackendError as exc:
        log.warning("Effect measurement failed, training continues: %s", exc)
        effects = 0

    # 2. Training set
    df, report = feature_builder.build_training_set(backend, settings)

    # 3-5. Candidate on the data before the hold-out, scored against production
    production = model_evaluator.load_production(settings)
    holdout = model_evaluator.choose_holdout(df["ts"].max(), settings, production)
    train, test = feature_builder.split_at(df, holdout.start)
    if train.empty or test.empty:
        raise ValueError(f"Not enough data for training and a hold-out from {holdout.start:%Y-%m-%d}")
    meters_train = sorted(train["meter_reference"].unique())
    candidate = model_trainer.train_boosters(train, meters_train)
    baseline = {t: test[f"profile_{t}"].fillna(train[t].mean()).to_numpy() for t in TARGETS}
    candidate_scores = model_evaluator.score(
        test, model_evaluator.predict_candidate(candidate, test, meters_train), baseline)
    production_scores = None
    if production is not None and production.model is not None and holdout.comparable:
        production_scores = model_evaluator.score(
            test, model_evaluator.predict_production(production, test), baseline)
    promote, reason = model_evaluator.decide(candidate_scores, production_scores, production,
                                             holdout, settings)
    for target in TARGETS:
        log.info("%s: candidate MAE P50 %.4f (baseline %.4f), pinball %.4f%s", target,
                 candidate_scores[f"{target}_mae_p50"], candidate_scores[f"{target}_mae_baseline"],
                 candidate_scores[f"{target}_pinball"],
                 f", production pinball {production_scores[f'{target}_pinball']:.4f}"
                 if production_scores else "")

    # 6. Final model on all data, so the newest months count
    full, profile = feature_builder.with_profile(df)
    meters = sorted(full["meter_reference"].unique())
    final = model_trainer.train_boosters(full, meters)

    # 7. Log, register, promote
    period = {"data_from": df["ts"].min().isoformat(), "data_until": df["ts"].max().isoformat(),
              "holdout_start": holdout.start.isoformat()}
    meta = {"features": FEATURES, "weather_vars": WEATHER_VARS, "quantiles": QUANTILES,
            "params": model_trainer.DEFAULT_PARAMS, "meters": meters, **period}
    params = {**{f"lgbm_{k}": v for k, v in model_trainer.DEFAULT_PARAMS.items()}, **period,
              "holdout_days": round((df["ts"].max() - holdout.start) / pd.Timedelta(days=1), 1),
              "meters": len(meters), "rows_train": len(train), "rows_holdout": len(test),
              "weather_vars": ",".join(WEATHER_VARS),
              "exclude_meters": ",".join(settings.exclude_meters) or "-",
              "import_id": request.import_id or "-"}
    metrics = {f"candidate_{k}": v for k, v in candidate_scores.items()}
    if production_scores:
        metrics.update({f"production_{k}": v for k, v in production_scores.items()})
    metrics.update({f"data_{k}": v for k, v in report.items()})
    metrics["effects_measured"] = effects
    tags = {"decision": reason,
            "production_version_before": production.version if production else "-"}
    version, run_id = model_evaluator.record(settings, boosters=final, profile=profile, meta=meta,
                                             params=params, metrics=metrics, tags=tags,
                                             promote=promote)
    log.info("Registered %s version %s, promoted: %s (%s)", settings.model_name, version,
             promote, reason)
    return {"run_id": run_id, "version": version, "promoted": promote, "reason": reason,
            "effects_measured": effects, "metrics": metrics, **period}


# ---------------------------------------------------------------------------
# Background worker and API
# ---------------------------------------------------------------------------

class Worker:
    """Runs training runs one at a time; keeps at most one run waiting."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.pending: queue.Queue[TrainingRunRequest] = queue.Queue(maxsize=1)
        self.thread = threading.Thread(target=self._loop, name="training-worker", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def submit(self, request: TrainingRunRequest) -> bool:
        try:
            self.pending.put_nowait(request)
            return True
        except queue.Full:
            return False

    def _loop(self) -> None:
        while True:
            request = self.pending.get()
            try:
                run_training_run(self.settings, request)
            except Exception:
                log.exception("Training run failed")


bearer = HTTPBearer(auto_error=False)
state: dict = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = Settings.from_env()
    missing = [name for name, value in [("BACKEND_API_URL", settings.backend_api_url),
                                        ("SES_TOKEN_TRAINING", settings.backend_token),
                                        ("SES_TOKEN_PROCESSING", settings.caller_token)] if not value]
    if missing:
        raise RuntimeError(f"Settings missing: {', '.join(missing)}")
    state["settings"] = settings
    state["worker"] = Worker(settings)
    state["worker"].start()
    yield


app = FastAPI(title="SES Ingest and training pipeline", version="0.1.0", lifespan=lifespan,
              description="Measures the effect of advice and trains the forecast model after every import.")


def processing_only(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> None:
    """Only the Data processing service may start training runs (401 otherwise)."""
    token = state["settings"].caller_token
    if credentials is None or not secrets.compare_digest(credentials.credentials, token):
        raise HTTPException(401, "Missing or unknown service token")


@app.get("/health", tags=["status"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/training-runs", tags=["training"], status_code=202,
          dependencies=[Depends(processing_only)])
def start_training_run(request: TrainingRunRequest | None = Body(None)) -> dict[str, str]:
    queued = state["worker"].submit(request or TrainingRunRequest())
    return {"status": "queued" if queued else "already_queued"}
