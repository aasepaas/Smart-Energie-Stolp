"""Settings of the Ingest and training pipeline, from environment variables."""

import os
from dataclasses import dataclass, field
from pathlib import Path


def _list(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


@dataclass
class Settings:
    # Backend API: address and the token of this service
    backend_api_url: str = ""
    backend_token: str = ""
    backend_timeout: float = 120
    # Token of the Data processing service, the only caller of POST /training-runs
    caller_token: str = ""

    # Model registry (MLflow)
    mlflow_tracking_uri: str = "http://mlflow:5000"
    experiment_name: str = "ses-training"
    model_name: str = "ses-forecast"
    production_alias: str = "production"

    # Training data: readings from this date on (earlier than the first reading is fine)
    training_start: str = "2024-01-01"
    # Meters left out of training, for example because of damaged data: "GV02"
    exclude_meters: list[str] = field(default_factory=list)
    weather_cache_dir: Path = Path("/tmp/ses-weather")

    # Evaluation on a hold-out period at the end of the data
    holdout_days: int = 60
    # Fewer days of data that the production model has not seen: no fair comparison
    min_holdout_days: int = 14
    # A candidate is promoted only if its pinball loss is at most this much worse than
    # production (0.01 = 1 %), it beats the baseline and its P10-P90 coverage is plausible
    promotion_tolerance: float = 0.01
    min_coverage: float = 0.60
    max_coverage: float = 0.95

    # Effect measurement: advice of this many days back is checked when no period is given
    effect_lookback_days: int = 180

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        return cls(
            backend_api_url=env("BACKEND_API_URL", ""),
            backend_token=env("SES_TOKEN_TRAINING", ""),
            backend_timeout=float(env("BACKEND_TIMEOUT", cls.backend_timeout)),
            caller_token=env("SES_TOKEN_PROCESSING", ""),
            mlflow_tracking_uri=env("MLFLOW_TRACKING_URI", cls.mlflow_tracking_uri),
            experiment_name=env("MLFLOW_EXPERIMENT", cls.experiment_name),
            model_name=env("MLFLOW_MODEL_NAME", cls.model_name),
            production_alias=env("MLFLOW_PRODUCTION_ALIAS", cls.production_alias),
            training_start=env("TRAINING_START", cls.training_start),
            exclude_meters=_list(env("EXCLUDE_METERS", "")),
            weather_cache_dir=Path(env("WEATHER_CACHE_DIR", str(cls.weather_cache_dir))),
            holdout_days=int(env("HOLDOUT_DAYS", cls.holdout_days)),
            min_holdout_days=int(env("MIN_HOLDOUT_DAYS", cls.min_holdout_days)),
            promotion_tolerance=float(env("PROMOTION_TOLERANCE", cls.promotion_tolerance)),
            min_coverage=float(env("MIN_COVERAGE", cls.min_coverage)),
            max_coverage=float(env("MAX_COVERAGE", cls.max_coverage)),
            effect_lookback_days=int(env("EFFECT_LOOKBACK_DAYS", cls.effect_lookback_days)),
        )
