"""Settings of the Forecast pipeline, from environment variables."""

import os
from dataclasses import dataclass, field
from datetime import time


@dataclass
class Settings:
    # Backend API: address and the token of this service
    backend_api_url: str = ""
    backend_token: str = ""
    backend_timeout: float = 120

    # Model registry (MLflow): the forecast pipeline only loads the version with this alias
    mlflow_tracking_uri: str = "http://mlflow:5000"
    model_name: str = "ses-forecast"
    production_alias: str = "production"

    # Local time (Europe/Amsterdam) of the evening run. The day-ahead prices for tomorrow
    # are published around 15:00, so 20:00 leaves room for the price client later on.
    run_time: time = field(default_factory=lambda: time(20, 0))

    # Touched while the schedule loop is alive; the Docker healthcheck checks its age
    heartbeat_file: str = "/tmp/forecast-pipeline.alive"

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        return cls(
            backend_api_url=env("BACKEND_API_URL", ""),
            backend_token=env("SES_TOKEN_FORECAST", ""),
            backend_timeout=float(env("BACKEND_TIMEOUT", cls.backend_timeout)),
            mlflow_tracking_uri=env("MLFLOW_TRACKING_URI", cls.mlflow_tracking_uri),
            model_name=env("MLFLOW_MODEL_NAME", cls.model_name),
            production_alias=env("MLFLOW_PRODUCTION_ALIAS", cls.production_alias),
            run_time=time.fromisoformat(env("RUN_TIME", "20:00")),
            heartbeat_file=env("HEARTBEAT_FILE", cls.heartbeat_file),
        )
