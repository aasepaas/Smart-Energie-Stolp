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
    # are published in the early afternoon, so at 20:00 they are there.
    run_time: time = field(default_factory=lambda: time(20, 0))

    # Price client: day-ahead prices per quarter hour. First Energy-Charts (the 'Apex data
    # API' in C4), then EnergyZero, then the prices already in the database. An empty
    # address skips that source; with no prices at all the advice only looks at the surplus.
    price_api_url: str = "https://api.energy-charts.info"
    price_fallback_url: str = "https://public.api.energyzero.nl"
    price_bidding_zone: str = "NL"
    price_timeout: float = 30
    price_attempts: int = 3           # tries per source
    price_retry_seconds: float = 20   # pause between two tries

    # Optimizer and ranker
    surplus_quantile: str = "p10"     # feed-in for the surplus: p10 (cautious, as in C4) or p50
    price_weight: float = 0.5         # kWh of shared energy that a saving of 1 euro is worth
    impact_high_kwh: float = 3.0      # expected shared kWh from which an advice is 'high'
    impact_medium_kwh: float = 1.0    # and from which it is 'medium'; below that 'low'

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
            price_api_url=env("PRICE_API_URL", cls.price_api_url),
            price_fallback_url=env("PRICE_FALLBACK_URL", cls.price_fallback_url),
            price_bidding_zone=env("PRICE_BIDDING_ZONE", cls.price_bidding_zone),
            price_timeout=float(env("PRICE_TIMEOUT", cls.price_timeout)),
            price_attempts=int(env("PRICE_ATTEMPTS", cls.price_attempts)),
            price_retry_seconds=float(env("PRICE_RETRY_SECONDS", cls.price_retry_seconds)),
            surplus_quantile=env("ADVICE_SURPLUS_QUANTILE", cls.surplus_quantile),
            price_weight=float(env("ADVICE_PRICE_WEIGHT", cls.price_weight)),
            impact_high_kwh=float(env("ADVICE_IMPACT_HIGH_KWH", cls.impact_high_kwh)),
            impact_medium_kwh=float(env("ADVICE_IMPACT_MEDIUM_KWH", cls.impact_medium_kwh)),
        )

    def __post_init__(self):
        if self.surplus_quantile not in ("p10", "p50", "p90"):
            raise ValueError(f"ADVICE_SURPLUS_QUANTILE must be p10, p50 or p90, "
                             f"not {self.surplus_quantile!r}")
