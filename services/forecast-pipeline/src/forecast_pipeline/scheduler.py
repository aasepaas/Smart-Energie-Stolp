"""Run scheduler (component 'Run scheduler' in C4 3.5).

Every evening at RUN_TIME (local time) it forecasts tomorrow, in this order:

1. model loader: the version with the alias `production` from the model registry;
2. backend client: the meters and the participant each one is linked to;
3. weather client: the weather forecast per quarter hour for tomorrow;
4. forecaster: P10/P50/P90 per meter, summed per participant;
5. backend client: the forecasts per participant to POST /v1/forecasts;
6. price client: the day-ahead prices per quarter, from Energy-Charts, else EnergyZero,
   else the prices already in the database; new prices to PUT /v1/energy-prices;
7. optimizer: every flexible appliance (GET /v1/appliances) at its best moment within its
   comfort window, by the expected surplus of the community and the price;
8. ranker: the top 3 advice per participant to PUT /v1/advice.

Without prices (no source has them) the run goes on, and the advice only looks at the
surplus. The acceptance model of C4 does not exist yet.
"""

import logging
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from ses_common.backend_client import BackendClient
from ses_common.features import TZ, quarters_of_day

from . import forecaster, model_loader, optimizer, price_client, ranker, weather_client
from .config import Settings
from .price_client import EnergyZeroClient, PriceClient

log = logging.getLogger("forecast_pipeline")
ZONE = ZoneInfo(TZ)


@dataclass
class ForecastRun:
    summary: dict              # what the run did, and the forecast for the community
    per_meter: pd.DataFrame    # meter_reference, ts and P10/P50/P90 per target
    prices: pd.DataFrame | None = None                  # ts and price_eur_per_kwh
    advice: list[ranker.Advice] = field(default_factory=list)


def run_forecast_run(settings: Settings, day: date | None = None, store: bool = True,
                     backend: BackendClient | None = None,
                     prices: list | None = None) -> ForecastRun:
    """Forecasts one day (default: tomorrow), stores it per participant, and makes the
    advice for that day.

    Raises NoProductionModel, ModelMismatch, WeatherError or BackendError. Before the
    forecast is stored nothing is written; a failure after that keeps the forecast.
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

    # 6. Day-ahead prices
    day_prices, price_source = fetch_prices(settings, day, backend, prices)
    prices_written = 0
    if store and day_prices is not None and price_source != "database":
        prices_written = backend.upsert_energy_prices(price_client.to_rows(day_prices))

    # 7. Optimizer: every flexible appliance at its best moment
    appliances = load_appliances(backend)
    total = forecaster.community(per_meter)
    timeline = optimizer.timeline(day, total, day_prices,
                                  feed_in=f"to_grid_{settings.surplus_quantile}")
    plans, unfit = optimizer.plan(appliances, timeline, settings.price_weight)

    # 8. Ranker: top 3 per participant
    advice = ranker.rank(plans, settings.impact_high_kwh, settings.impact_medium_kwh)
    advice_written = backend.replace_advice(day, ranker.to_items(advice)) if store and advice else 0
    for a in advice:
        log.debug("Advice %d for %s: %s", a.rank, a.plan.appliance.participant_id, ranker.describe(a))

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
        "community": forecaster.summarise(total),
        "prices": None if day_prices is None else {
            "source": price_source,
            "quarters": len(day_prices),
            "min_eur_per_kwh": float(day_prices["price_eur_per_kwh"].min()),
            "max_eur_per_kwh": float(day_prices["price_eur_per_kwh"].max()),
            "rows_written": prices_written,
        },
        "advice": {
            "appliances": len(appliances),
            "not_fitting": len(unfit),
            "advice": len(advice),
            "participants": len({a.plan.appliance.participant_id for a in advice}),
            **{level: sum(a.impact == level for a in advice) for level in ("high", "medium", "low")},
            "rows_written": advice_written,
        },
    }
    c = summary["community"]
    log.info("Forecast %s with %s: feed-in %.1f kWh, consumption %.1f kWh, %d quarters with "
             "surplus; %d rows written for %d participants", day, model.label,
             c["to_grid_p50_kwh"], c["from_grid_p50_kwh"], c["surplus_quarters"], written,
             summary["participants"])
    adv = summary["advice"]
    log.info("Advice for %s: %d advice for %d participants (%d high, %d medium, %d low) from "
             "%d appliances%s; %d written", day, adv["advice"], adv["participants"], adv["high"],
             adv["medium"], adv["low"], adv["appliances"],
             "" if day_prices is not None else ", without prices", advice_written)
    return ForecastRun(summary, per_meter, day_prices, advice)


def price_sources(settings: Settings) -> list:
    """The price APIs in order of preference; a source without an address is left out."""
    sources = []
    if settings.price_api_url:
        sources.append(PriceClient(settings.price_api_url, settings.price_bidding_zone,
                                   settings.price_timeout))
    if settings.price_fallback_url:
        sources.append(EnergyZeroClient(settings.price_fallback_url, settings.price_timeout))
    return sources


def fetch_prices(settings: Settings, day: date, backend: BackendClient,
                 sources: list | None = None) -> tuple[pd.DataFrame | None, str | None]:
    """The day-ahead prices of the day and where they come from: the first price API that has
    them, else the prices already in the database. (None, None) when there are none; the
    run goes on and the advice only looks at the surplus."""
    if sources is None:
        sources = price_sources(settings)
    elif not isinstance(sources, list):
        sources = [sources]
    found = price_client.fetch_day_ahead(day, sources, settings.price_attempts,
                                         settings.price_retry_seconds)
    if found is not None:
        prices, source = found
    else:
        quarters = quarters_of_day(day)
        stored = backend.list_energy_prices(quarters[0], quarters[-1] + pd.Timedelta(minutes=15))
        if not stored:
            log.warning("No day-ahead prices for %s from %s or the database; the advice only "
                        "looks at the surplus", day, " or ".join(s.name for s in sources) or "no API")
            return None, None
        prices = pd.DataFrame({"ts": pd.to_datetime([r["ts"] for r in stored], utc=True),
                               "price_eur_per_kwh": [float(r["price_eur_per_kwh"]) for r in stored]})
        source = "database"
    expected = len(quarters_of_day(day))
    if len(prices) < expected:
        log.warning("Day-ahead prices for only %d of %d quarters of %s", len(prices), expected, day)
    log.info("Day-ahead prices for %s from %s: %d quarters, %.3f to %.3f EUR/kWh", day, source,
             len(prices), prices["price_eur_per_kwh"].min(), prices["price_eur_per_kwh"].max())
    return prices, source


def load_appliances(backend: BackendClient) -> list[optimizer.Appliance]:
    """The flexible appliances; a row that cannot be read is logged and skipped."""
    appliances = []
    for row in backend.list_appliances():
        try:
            appliances.append(optimizer.appliance_from_row(row))
        except (KeyError, ValueError, TypeError) as exc:
            log.warning("Appliance %s of participant %s skipped: %s", row.get("id"),
                        row.get("participant_id"), exc)
    if not appliances:
        log.info("No flexible appliances, so no advice")
    return appliances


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
