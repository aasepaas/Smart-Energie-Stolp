"""Weather per quarter hour from Open-Meteo, used by training and forecasting alike.

The variables and the time alignment are defined here only, so the model always gets
the same weather when it is trained as when it forecasts. To use other variables,
change SOLAR_VARS or OTHER_VARS and train a new model.

Uses only the Python standard library for HTTP.
"""

import json
from datetime import date, datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from . import config

# Global horizontal irradiance (GHI) in W/m²: what solar panels can generate
SOLAR_VARS = ["shortwave_radiation"]
# Temperature in °C: hot panels generate less, and consumption (heating) depends on it
OTHER_VARS = ["temperature_2m"]
WEATHER_VARS = [*OTHER_VARS, *SOLAR_VARS]

# Radiation is the mean over the 15 minutes BEFORE the timestamp: the value at 12:15
# describes 12:00-12:15. Meter readings use the START of the quarter (12:00), so these
# variables are moved 15 minutes back. Temperature is an instantaneous value.
BACKWARD_VARS = SOLAR_VARS

QUARTER = timedelta(minutes=15)


class WeatherRequestError(RuntimeError):
    """Open-Meteo could not be reached or returned an error."""


def get_json(base_url: str, params: dict) -> dict:
    url = f"{base_url}?{urlencode(params)}"
    try:
        with urlopen(url, timeout=config.WEATHER_TIMEOUT) as response:
            data = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise WeatherRequestError(f"Request to {base_url} failed: {exc}") from exc
    if data.get("error"):
        raise WeatherRequestError(data.get("reason", "Open-Meteo returned an error"))
    return data


def fetch_quarters(url: str, start_date: date, end_date: date) -> list[dict]:
    """Weather per quarter hour (UTC) for the days start_date up to and including end_date.

    Returns a list of {"time": start of the quarter (aware datetime), <variable>: value}.
    A value can be None when Open-Meteo has no data for it.
    """
    data = get_json(url, {
        "latitude": config.WEATHER_LATITUDE,
        "longitude": config.WEATHER_LONGITUDE,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "minutely_15": ",".join(WEATHER_VARS),
        "timezone": "UTC",
    })
    if "minutely_15" not in data:
        raise WeatherRequestError("Open-Meteo returned no 15-minute data")
    quarters = data["minutely_15"]
    times = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in quarters["time"]]
    by_time = {t: i for i, t in enumerate(times)}

    rows = []
    for index, timestamp in enumerate(times):
        later = by_time.get(timestamp + QUARTER)
        if later is None:  # last quarter: the radiation after it was not requested
            continue
        row = {"time": timestamp}
        for var in WEATHER_VARS:
            row[var] = quarters[var][later if var in BACKWARD_VARS else index]
        rows.append(row)
    return rows
