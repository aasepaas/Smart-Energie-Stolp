"""Forecaster (component 'Forecaster' in C4 3.5).

Forecasts feed-in and consumption per meter and quarter hour with P10, P50 and P90, using
the production model. The model works per meter; the database stores forecasts per
participant, so the meters of one participant are added up.

Adding quantiles up: the sum of the P50s is a fair estimate of the total, but the sum of
the P10s is lower than the real P10 of the total (not all meters fall short at the same
time), and the sum of the P90s is higher. For a participant with one meter this makes no
difference; for the community the bands are on the cautious side.
"""

from datetime import date

import numpy as np
import pandas as pd

from ses_common.features import TZ
from ses_common.forecast_model import INPUT_COLUMNS, OUTPUT_COLUMNS

from .model_loader import ProductionModel


def forecast_meters(model: ProductionModel, meters: list[str], weather: pd.DataFrame) -> pd.DataFrame:
    """Per meter and quarter: meter_reference, ts and the OUTPUT_COLUMNS in kWh."""
    grid = pd.MultiIndex.from_product([meters, weather["ts"]], names=["meter_reference", "ts"])
    quarters = grid.to_frame(index=False).merge(weather, on="ts", how="left")
    return model.model.predict(quarters[INPUT_COLUMNS]).reset_index(drop=True)


def per_participant(forecast: pd.DataFrame, meters: pd.DataFrame) -> pd.DataFrame:
    """Sum of the forecasts of the meters of each participant. Meters without a
    participant are left out: the database has no place for their forecast."""
    linked = meters.dropna(subset=["participant_id"])[["meter_reference", "participant_id"]]
    df = forecast.merge(linked.astype({"meter_reference": str, "participant_id": str}),
                        on="meter_reference")
    return df.groupby(["participant_id", "ts"], as_index=False)[OUTPUT_COLUMNS].sum()


def to_rows(forecast: pd.DataFrame, run_date: date, model_version: str) -> list[dict]:
    """Rows for POST /v1/forecasts: kWh with 3 decimals, like the database stores them."""
    rows = []
    for record in forecast.to_dict("records"):
        row = {"participant_id": record["participant_id"], "ts": record["ts"].isoformat(),
               "run_date": run_date.isoformat(), "model_version": model_version}
        row.update({c: round(float(record[c]), 3) for c in OUTPUT_COLUMNS})
        rows.append(row)
    return rows


def community(forecast: pd.DataFrame) -> pd.DataFrame:
    """All meters added up per quarter, with the expected surplus (feed-in minus consumption)."""
    total = forecast.groupby("ts", as_index=False)[OUTPUT_COLUMNS].sum()
    total["surplus_p50"] = total["to_grid_p50"] - total["from_grid_p50"]
    return total


def summarise(total: pd.DataFrame, window_quarters: int = 8) -> dict:
    """Day totals and the window with the largest expected surplus (default 2 hours)."""
    surplus = total["surplus_p50"].to_numpy()
    summary = {
        "to_grid_p50_kwh": round(float(total["to_grid_p50"].sum()), 1),
        "from_grid_p50_kwh": round(float(total["from_grid_p50"].sum()), 1),
        "surplus_quarters": int((surplus > 0).sum()),
        "surplus_p50_kwh": round(float(surplus.clip(min=0).sum()), 1),
        "best_window": None,
    }
    if len(surplus) >= window_quarters:
        sums = np.convolve(surplus, np.ones(window_quarters), mode="valid")
        start = int(np.argmax(sums))
        if sums[start] > 0:
            local = total["ts"].dt.tz_convert(TZ)
            end = local.iloc[start + window_quarters - 1] + pd.Timedelta(minutes=15)
            summary["best_window"] = {"start": f"{local.iloc[start]:%H:%M}", "end": f"{end:%H:%M}",
                                      "surplus_p50_kwh": round(float(sums[start]), 1)}
    return summary
