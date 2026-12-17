"""Price client (component 'Price client' in C4 3.5).

Fetches the dynamic day-ahead prices (EPEX SPOT) per quarter hour for one Dutch day. The
'Apex data API' of the C4 model is filled in with the Energy-Charts API of Fraunhofer ISE,
which publishes the day-ahead prices per bidding zone without an API key:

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

import httpx
import numpy as np
import pandas as pd

from ses_common.features import quarters_of_day

QUARTER = pd.Timedelta(minutes=15)
COLUMNS = ["ts", "price_eur_per_kwh"]


class PriceError(RuntimeError):
    """The price API is not reachable, refused the request or gave an unexpected answer."""


class PriceClient:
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


def to_rows(prices: pd.DataFrame) -> list[dict]:
    """Rows for PUT /v1/energy-prices."""
    return [{"ts": ts.isoformat(), "price_eur_per_kwh": float(price)}
            for ts, price in prices[COLUMNS].itertuples(index=False)]
