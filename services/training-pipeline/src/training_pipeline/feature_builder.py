"""Feature builder (component 'Feature builder' in C4 3.4).

Builds the training set: readings from the Backend API, cleaned onto a full quarter-hour
grid, with calendar features and historical weather per quarter. No lag features of
yesterday, because meter data arrives only a few times per year.
"""

import logging

import pandas as pd

from ses_common.backend_client import BackendClient
from ses_common.features import (TARGETS, add_calendar, add_profile, add_weather, make_profile,
                                 weather_history)

from .config import Settings

log = logging.getLogger(__name__)


def clean(readings: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Removes invalid rows and puts every meter on a full quarter-hour grid.

    A missing quarter becomes NaN and is marked in is_gap, never 0: a gap means that
    nothing was measured, not that no energy flowed.
    """
    report = {"rows_read": len(readings)}
    df = readings

    invalid = df[TARGETS].isna().any(axis=1) | (df[TARGETS] < 0).any(axis=1)
    report["rows_invalid"] = int(invalid.sum())
    df = df[~invalid]

    off_grid = df["ts"].dt.minute % 15 != 0
    report["rows_off_quarter"] = int(off_grid.sum())
    df = df[~off_grid]

    duplicate = df.duplicated(["meter_reference", "ts"], keep="last")
    report["rows_duplicate"] = int(duplicate.sum())
    df = df[~duplicate]

    frames = []
    for meter, group in df.groupby("meter_reference"):
        grid = pd.date_range(group["ts"].min(), group["ts"].max(), freq="15min")
        group = group.set_index("ts").reindex(grid)
        group.index.name = "ts"
        group["meter_reference"] = meter
        frames.append(group.reset_index())
    if not frames:
        raise ValueError("No valid readings to train on")
    df = pd.concat(frames, ignore_index=True)
    df["is_gap"] = df[TARGETS].isna().any(axis=1)
    report["quarters_missing"] = int(df["is_gap"].sum())
    report["meters"] = int(df["meter_reference"].nunique())
    return df, report


def build_training_set(backend: BackendClient, settings: Settings) -> tuple[pd.DataFrame, dict]:
    """All readings with calendar and weather. Raises WeatherError without weather."""
    start = pd.Timestamp(settings.training_start, tz="UTC")
    end = pd.Timestamp.now(tz="UTC").ceil("D")
    readings = backend.list_readings(start, end)
    log.info("Fetched %d readings from the Backend API", len(readings))
    if settings.exclude_meters:
        readings = readings[~readings["meter_reference"].isin(settings.exclude_meters)]
        log.info("Meters left out: %s", ", ".join(settings.exclude_meters))

    df, report = clean(readings)
    df = df[~df["is_gap"]].drop(columns="is_gap")
    df = add_calendar(df)
    df = add_weather(df, weather_history(df["ts"].min(), df["ts"].max(), settings.weather_cache_dir))
    return df.sort_values(["meter_reference", "ts"], ignore_index=True), report


def split_at(df: pd.DataFrame, holdout_start: pd.Timestamp) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Splits on time: everything before holdout_start is training, the rest is hold-out.

    The meter profile is calculated from the training part only and added to both,
    so no information from the hold-out period leaks into the model.
    """
    train, holdout = df[df["ts"] < holdout_start], df[df["ts"] >= holdout_start]
    profile = make_profile(train)
    return add_profile(train, profile), add_profile(holdout, profile)


def with_profile(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """All data with the profile calculated from all data: input for the final model."""
    profile = make_profile(df)
    return add_profile(df, profile), profile
