"""Run scheduler (component 'Run scheduler' in C4 3.5).

Every evening at RUN_TIME (local time) it forecasts tomorrow, in this order:

1. model loader: the version with the alias `production` from the model registry;
2. backend client: the meters and the participant each one is linked to;
3. weather client: the weather forecast per quarter hour for tomorrow;
4. forecaster: P10/P50/P90 per meter, summed per participant;
5. backend client: the forecasts per participant to POST /v1/forecasts.

Not built yet: the price client, the optimizer and the ranker (advice).
"""

import logging
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from ses_common.backend_client import BackendClient
from ses_common.features import TZ, quarters_of_day

from . import forecaster, model_loader, weather_client
from .config import Settings

log = logging.getLogger("forecast_pipeline")
ZONE = ZoneInfo(TZ)


@dataclass
class ForecastRun:
    summary: dict              # what the run did, and the forecast for the community
    per_meter: pd.DataFrame    # meter_reference, ts and P10/P50/P90 per target


def run_forecast_run(settings: Settings, day: date | None = None, store: bool = True,
                     backend: BackendClient | None = None) -> ForecastRun:
    """Forecasts one day (default: tomorrow) and stores it per participant.

    Raises NoProductionModel, ModelMismatch, WeatherError or BackendError; then nothing is stored.
    """
    run_date = datetime.now(ZONE).date()   # the evening the forecast is made
    day = day or run_date + timedelta(days=1)
    log.info("Forecast run for %s", day)

    # 1. Model
    model = model_loader.load_production(settings)

    # 2. Meters and participants
    backend = backend or BackendClient(settings.backend_api_url, settings.backend_token,
                                       settings.backend_timeout)
    meters = backend.list_meters()
    known = set(model.meters)
    not_in_model = sorted(set(meters["meter_reference"]) - known)
    if not_in_model:
        log.warning("Not in the model yet, so no forecast (new meters, wait for the next "
                    "training): %s", ", ".join(not_in_model))
    linked = set(meters.dropna(subset=["participant_id"])["meter_reference"])
    unlinked = sorted(known - linked)
    if unlinked:
        log.warning("%d of %d meters are not linked to a participant; their forecast is not "
                    "stored: %s", len(unlinked), len(known), ", ".join(unlinked))

    # 3. Weather for every quarter of the day (92 or 100 when the clock changes)
    weather = weather_client.forecast_for(quarters_of_day(day))

    # 4. Forecast per meter, then per participant
    per_meter = forecaster.forecast_meters(model, model.meters, weather)
    per_participant = forecaster.per_participant(per_meter, meters)
    rows = forecaster.to_rows(per_participant, run_date, model.label)

    # 5. Store
    written = backend.add_forecasts(rows) if store and rows else 0

    summary = {
        "day": day.isoformat(),
        "run_date": run_date.isoformat(),
        "model_version": model.label,
        "quarters": len(weather),
        "meters_forecast": len(model.meters),
        "participants": int(per_participant["participant_id"].nunique()),
        "rows_written": written,
        "stored": store,
        "unlinked_meters": unlinked,
        "meters_not_in_model": not_in_model,
        "community": forecaster.summarise(forecaster.community(per_meter)),
    }
    c = summary["community"]
    log.info("Forecast %s with %s: feed-in %.1f kWh, consumption %.1f kWh, %d quarters with "
             "surplus; %d rows written for %d participants", day, model.label,
             c["to_grid_p50_kwh"], c["from_grid_p50_kwh"], c["surplus_quarters"], written,
             summary["participants"])
    return ForecastRun(summary, per_meter)


def next_run_at(now: datetime, run_time) -> datetime:
    """The next moment it is run_time in the Netherlands (today, or else tomorrow)."""
    local = now.astimezone(ZONE)
    at = datetime.combine(local.date(), run_time, tzinfo=ZONE)
    if at <= local:
        at = datetime.combine(local.date() + timedelta(days=1), run_time, tzinfo=ZONE)
    return at


def run_daily(settings: Settings) -> None:
    """Runs every evening at settings.run_time. A failed run is logged and retried the next
    evening; the loop itself only stops when the container stops.

    While waiting it touches settings.heartbeat_file at least every 5 minutes, so the Docker
    healthcheck can see that the loop is alive (there is no HTTP server to ask).
    """
    heartbeat = Path(settings.heartbeat_file)
    while True:
        heartbeat.touch()
        at = next_run_at(datetime.now(timezone.utc), settings.run_time)
        log.info("Next forecast run at %s", at.isoformat())
        # Compare in UTC: subtracting two local times ignores a daylight saving change
        while (remaining := (at - datetime.now(timezone.utc)).total_seconds()) > 0:
            time.sleep(min(remaining, 300))
            heartbeat.touch()
        try:
            run_forecast_run(settings)
        except Exception:  # the next evening should run anyway
            log.exception("Forecast run failed; next attempt at the next run time")
