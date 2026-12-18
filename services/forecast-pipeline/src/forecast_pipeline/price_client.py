"""Price client (component 'Price client' in C4 3.5).

Fetches the dynamic day-ahead prices (EPEX SPOT) per quarter hour for one Dutch day, from
the first source that has them (see fetch_day_ahead):

1. Energy-Charts (Fraunhofer ISE), the 'Apex data API' of the C4 model;
2. EnergyZero, the same EPEX prices, as a second source when the first one is down;
3. (in scheduler.fetch_prices) the prices already in the database, from an earlier run.

Each source is tried a few times with a pause, because a public API can be away for a
moment (503) or ask to slow down (429).

Energy-Charts publishes the day-ahead prices per bidding zone without an API key:

    GET {PRICE_API_URL}/price?bzn=NL&start=2026-12-12&end=2026-12-12

A date is read in the local time of the bidding zone, so this asks for one Dutch day. The
answer holds parallel lists:

    {"unix_seconds": [...], "price": [...], "unit": "EUR / MWh", "license_info": "..."}

Since October 2025 the day-ahead market trades quarter hours. An answer per hour is spread
over its four quarters, so the rest of the pipeline always gets quarters. A price that is
not published yet is null and is left out.

The prices for tomorrow are published in the early afternoon, so at the evening run they
are there. The public API allows a few requests per minute; one per evening is plenty.
"""

from datetime import date

import logging
import time
from datetime import datetime

import httpx
import numpy as np
import pandas as pd

from ses_common.features import quarters_of_day

log = logging.getLogger("forecast_pipeline")
QUARTER = pd.Timedelta(minutes=15)
COLUMNS = ["ts", "price_eur_per_kwh"]


class PriceError(RuntimeError):
    """The price API is not reachable, refused the request or gave an unexpected answer."""


class PriceClient:
    """Energy-Charts (the first source)."""

    name = "energy-charts"

    def __init__(self, base_url: str, bidding_zone: str = "NL", timeout: float = 30,
                 transport: httpx.BaseTransport | None = None):
        if not base_url:
            raise PriceError("No price API address set (PRICE_API_URL)")
        self.bidding_zone = bidding_zone
        self._http = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout,
                                  transport=transport)

    def day_ahead(self, day: date) -> pd.DataFrame:
        """ts (UTC, start of the quarter) and price_eur_per_kwh for every quarter of the
        Dutch day that has a price; sorted by ts, possibly empty."""
        params = {"bzn": self.bidding_zone, "start": day.isoformat(), "end": day.isoformat()}
        try:
            response = self._http.get("/price", params=params)
        except httpx.HTTPError as exc:
            raise PriceError(f"Price API not reachable: {exc}") from exc
        if response.status_code == 429:
            raise PriceError("Price API: too many requests (429); try again in a minute")
        if response.is_error:
            raise PriceError(f"Price API returned {response.status_code}: {response.text[:200]}")
        try:
            body = response.json()
            seconds, prices = body["unix_seconds"], body["price"]
            unit = body.get("unit") or "EUR / MWh"
        except (ValueError, KeyError, TypeError) as exc:
            raise PriceError(f"Unexpected answer from the price API: {exc}") from exc
        return to_quarters(seconds, prices, unit, day)


def to_quarters(seconds: list, prices: list, unit: str, day: date) -> pd.DataFrame:
    """Prices of the API as EUR/kWh per quarter of `day` (hours are spread over 4 quarters)."""
    if len(seconds) != len(prices):
        raise PriceError(f"Price API gave {len(seconds)} times but {len(prices)} prices")
    series = pd.Series(prices, index=pd.to_datetime(seconds, unit="s", utc=True),
                       dtype="float64").dropna().sort_index()
    if series.empty:
        return pd.DataFrame(columns=COLUMNS)

    steps = series.index.to_series().diff().dropna()
    if not steps.empty and steps.min() >= pd.Timedelta(hours=1):
        # One price per hour: the same price for each of its four quarters
        offsets = np.tile(np.arange(4) * QUARTER, len(series))
        series = pd.Series(np.repeat(series.to_numpy(), 4),
                           index=series.index.repeat(4) + offsets)

    if "mwh" in unit.lower().replace(" ", ""):
        series = series / 1000  # EUR/MWh -> EUR/kWh
    series = series.reindex(quarters_of_day(day)).dropna()
    return pd.DataFrame({"ts": series.index, "price_eur_per_kwh": series.round(5).to_numpy()})


class EnergyZeroClient:
    """EnergyZero (the second source): the same EPEX day-ahead prices, already in EUR/kWh.

        GET {PRICE_FALLBACK_URL}/public/v1/prices?energyType=ENERGY_TYPE_ELECTRICITY
            &date=18-12-2026&interval=INTERVAL_QUARTER

    The date is the Dutch day. The answer has several price lists; "base" is the market
    price without VAT, the same as the price of Energy-Charts:

        {"base": [{"start": "2026-12-17T23:00:00Z", "end": "...", "price": {"value": 0.123}}, ...]}
    """

    name = "energyzero"

    def __init__(self, base_url: str, timeout: float = 30,
                 transport: httpx.BaseTransport | None = None):
        if not base_url:
            raise PriceError("No second price API address set (PRICE_FALLBACK_URL)")
        self._http = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout,
                                  transport=transport, headers={"Accept": "application/json"})

    def day_ahead(self, day: date) -> pd.DataFrame:
        params = {"energyType": "ENERGY_TYPE_ELECTRICITY", "date": day.strftime("%d-%m-%Y"),
                  "interval": "INTERVAL_QUARTER"}
        try:
            response = self._http.get("/public/v1/prices", params=params)
        except httpx.HTTPError as exc:
            raise PriceError(f"EnergyZero not reachable: {exc}") from exc
        if response.status_code == 404:
            return pd.DataFrame(columns=COLUMNS)   # no prices for this day yet
        if response.is_error:
            raise PriceError(f"EnergyZero returned {response.status_code}: {response.text[:200]}")
        try:
            items = response.json()["base"]
            seconds = [int(datetime.fromisoformat(i["start"].replace("Z", "+00:00")).timestamp())
                       for i in items]
            prices = [float(i["price"]["value"]) for i in items]
        except (ValueError, KeyError, TypeError) as exc:
            raise PriceError(f"Unexpected answer from EnergyZero: {exc}") from exc
        return to_quarters(seconds, prices, "EUR / kWh", day)


def fetch_day_ahead(day: date, sources: list, attempts: int = 3,
                    pause: float = 20) -> tuple[pd.DataFrame, str] | None:
    """The prices of the first source that has them, and its name; None when none has.

    Each source gets `attempts` tries with `pause` seconds in between. A source that answers
    but has no prices for the day yet is not tried again: the next source is asked.
    """
    for source in sources:
        for attempt in range(1, attempts + 1):
            try:
                prices = source.day_ahead(day)
            except PriceError as exc:
                log.warning("Prices from %s, attempt %d of %d failed: %s", source.name,
                            attempt, attempts, exc)
                if attempt < attempts:
                    time.sleep(pause)
                continue
            if prices.empty:
                log.warning("%s has no prices for %s yet", source.name, day)
                break
            return prices, source.name
    return None


def to_rows(prices: pd.DataFrame) -> list[dict]:
    """Rows for PUT /v1/energy-prices."""
    return [{"ts": ts.isoformat(), "price_eur_per_kwh": float(price)}
            for ts, price in prices[COLUMNS].itertuples(index=False)]
