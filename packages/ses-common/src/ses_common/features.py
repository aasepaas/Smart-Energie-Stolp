"""Features of the forecast model, shared by training and forecasting.

The training pipeline and the forecast pipeline both use these functions, so the model
gets exactly the same features at forecast time as it was trained on.

Weather is mandatory: when it is missing, or more than a single quarter is missing,
WeatherError is raised. The model must never be trained or used without weather.

Weather source
    Training:    Open-Meteo Historical Forecast API: the forecasts as they were made back then
    Forecasting: Open-Meteo Forecast API: the forecast for tomorrow
    So the model learns from forecast weather, just like what it gets every evening.

No lag features ("consumption of yesterday"): meter data arrives only a few times per
year, so yesterday's reading is not available when the forecast is made.
"""

from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from . import config
from .weather import WEATHER_VARS, WeatherRequestError, fetch_quarters

TZ = "Europe/Amsterdam"
TARGETS = ["to_grid_kwh", "from_grid_kwh"]
CALENDAR = ["quarter_of_day", "weekday", "is_weekend", "doy_sin", "doy_cos", "is_holiday"]
PROFILE = [f"profile_{t}" for t in TARGETS]
FEATURES = ["meter_reference", *CALENDAR, *WEATHER_VARS, *PROFILE]


class WeatherError(RuntimeError):
    """Weather is missing or incomplete: the model must not run."""


# ---------------------------------------------------------------------------
# Time and calendar
# ---------------------------------------------------------------------------

def quarters_of_day(day: date) -> pd.DatetimeIndex:
    """All quarters of a Dutch day in UTC (92 or 100 when daylight saving time changes)."""
    start = pd.Timestamp(day, tz=TZ)
    end = pd.Timestamp(day + timedelta(days=1), tz=TZ)
    return pd.date_range(start, end, freq="15min", inclusive="left").tz_convert("UTC")


def add_calendar(df: pd.DataFrame) -> pd.DataFrame:
    """Calendar features in local time, because behaviour follows the clock in the Netherlands."""
    import holidays

    local = df["ts"].dt.tz_convert(TZ)
    df["quarter_of_day"] = local.dt.hour * 4 + local.dt.minute // 15  # 0..95
    df["weekday"] = local.dt.day_of_week                                 # 0 = Monday
    df["is_weekend"] = (df["weekday"] >= 5).astype("int8")
    # No "month": a tree model cannot estimate for months it never saw.
    # Day of the year on a circle, so 31 December and 1 January are close together.
    doy = local.dt.day_of_year
    df["doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    df["doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
    nl = holidays.Netherlands(years=range(local.dt.year.min(), local.dt.year.max() + 1))
    df["is_holiday"] = local.dt.date.map(lambda d: d in nl).astype("int8")
    return df


# ---------------------------------------------------------------------------
# Weather
# ---------------------------------------------------------------------------

def fetch_weather(url: str, start_date: date, end_date: date) -> pd.DataFrame:
    """Weather per quarter as a table; ts is the start of the quarter (UTC)."""
    try:
        rows = fetch_quarters(url, start_date, end_date)
    except WeatherRequestError as exc:
        raise WeatherError(str(exc)) from exc
    weather = pd.DataFrame(rows).rename(columns={"time": "ts"})
    weather["ts"] = pd.to_datetime(weather["ts"], utc=True)
    weather[WEATHER_VARS] = weather[WEATHER_VARS].astype(float)  # None becomes NaN
    return weather


def to_quarters(weather: pd.DataFrame, quarters: pd.DatetimeIndex) -> pd.DataFrame:
    """Selects the requested quarters. A single missing quarter is interpolated between
    its neighbours; when more is missing, WeatherError is raised."""
    w = weather.set_index("ts")[WEATHER_VARS].sort_index()
    q = (w.reindex(w.index.union(quarters))
         .interpolate("time", limit=1, limit_area="inside").loc[quarters])
    missing = q.isna().any(axis=1)
    if missing.any():
        raise WeatherError(f"Weather is missing for {int(missing.sum())} quarters, "
                           f"for example {q.index[missing][0]:%Y-%m-%d %H:%M} UTC")
    return q.rename_axis("ts").reset_index()


def weather_history(start: pd.Timestamp, end: pd.Timestamp, cache_dir: Path | str) -> pd.DataFrame:
    """Weather per quarter from start to end (UTC) for training. Cached on disk."""
    first, last = start.date() - timedelta(days=1), end.date() + timedelta(days=1)
    cache = Path(cache_dir) / f"weather15_{first}_{last}.parquet"
    weather = pd.read_parquet(cache) if cache.exists() else None
    if weather is None or list(weather.columns) != ["ts", *WEATHER_VARS]:
        # No cache, or a cache with other variables: fetch again
        weather = fetch_weather(config.OPEN_METEO_HISTORICAL_URL, first, last)
        cache.parent.mkdir(parents=True, exist_ok=True)
        weather.to_parquet(cache, index=False)
    return to_quarters(weather, pd.date_range(start, end, freq="15min"))


def weather_forecast(quarters: pd.DatetimeIndex) -> pd.DataFrame:
    """Weather forecast per quarter for the forecast of tomorrow. Never cached."""
    first = quarters.min().date() - timedelta(days=1)
    last = quarters.max().date() + timedelta(days=1)
    return to_quarters(fetch_weather(config.OPEN_METEO_FORECAST_URL, first, last), quarters)


def add_weather(df: pd.DataFrame, weather: pd.DataFrame) -> pd.DataFrame:
    df = df.merge(weather, on="ts", how="left")
    if df[WEATHER_VARS].isna().any().any():
        raise WeatherError("Weather is missing for some quarters after joining")
    return df


# ---------------------------------------------------------------------------
# Meter profile
# ---------------------------------------------------------------------------

PROFILE_KEYS = ["meter_reference", "quarter_of_day", "is_weekend"]


def make_profile(train: pd.DataFrame) -> pd.DataFrame:
    """Mean feed-in and consumption per meter, quarter of the day and weekday/weekend.

    Only from training data: otherwise information from the future leaks into the model.
    """
    return (train.groupby(PROFILE_KEYS, observed=True)[TARGETS].mean()
            .rename(columns={t: f"profile_{t}" for t in TARGETS}).reset_index())


def add_profile(df: pd.DataFrame, profile: pd.DataFrame) -> pd.DataFrame:
    df = df.drop(columns=[c for c in PROFILE if c in df.columns])
    df["meter_reference"] = df["meter_reference"].astype(str)
    profile = profile.assign(meter_reference=profile["meter_reference"].astype(str))
    return df.merge(profile, on=PROFILE_KEYS, how="left")


def check_features(df: pd.DataFrame) -> None:
    """Raises when a feature is missing, so the model is never trained without weather."""
    missing = [c for c in FEATURES if c not in df.columns]
    if missing:
        raise WeatherError(f"Features are missing: {', '.join(missing)}")
