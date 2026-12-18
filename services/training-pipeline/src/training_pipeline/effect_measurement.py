"""Effect measurement (component 'Effect measurement' in C4 3.4).

Measures whether advice was followed by comparing the actual consumption of the
participant in the suggested time window with the P50 forecast for that window:

    measured_effect_kwh = actual from_grid in the window - forecast from_grid P50 in the window

A positive effect means more consumption in the window than expected: the participant
probably shifted consumption to the advised moment. The forecast used is the one made
on the evening before the advice date (the latest run_date before the advice date).

Advice is only measured when the readings of all the participant's meters and the
forecast are complete for the whole window; otherwise it is tried again after the next
import. Advice that already has a measured effect is skipped.

Limitation: from_grid is net consumption from the grid. When a participant runs an
appliance on their own solar power, the grid does not see it.
"""

import logging
from datetime import date

import pandas as pd

from ses_common.backend_client import BackendClient

log = logging.getLogger(__name__)


def measure_effects(backend: BackendClient, start_date: date, end_date: date) -> int:
    """Measures the effect of advice with advice_date in [start_date, end_date].

    Returns the number of advice items whose effect was recorded.
    """
    advice = [a for a in backend.list_advice(start_date, end_date)
              if a.get("measured_effect_kwh") is None]
    if not advice:
        return 0

    meters = backend.list_meters().dropna(subset=["participant_id"])
    meters_of = meters.groupby("participant_id")["meter_reference"].apply(list).to_dict()
    windows = [(pd.Timestamp(a["suggested_start"]), pd.Timestamp(a["suggested_end"])) for a in advice]
    lo, hi = min(w[0] for w in windows), max(w[1] for w in windows)
    readings = backend.list_readings(lo, hi)
    forecasts = backend.list_forecasts(lo, hi)

    effects = []
    for item, (start, end) in zip(advice, windows):
        participant = str(item["participant_id"])
        own_meters = meters_of.get(participant, [])
        quarters = pd.date_range(start, end, freq="15min", inclusive="left")
        if not own_meters or len(quarters) == 0:
            continue

        actual = readings[readings["meter_reference"].isin(own_meters)
                          & readings["ts"].isin(quarters)]
        if len(actual) < len(quarters) * len(own_meters):
            continue  # not all readings imported yet

        advice_date = date.fromisoformat(str(item["advice_date"]))
        forecast = forecasts[(forecasts["participant_id"].astype(str) == participant)
                             & forecasts["ts"].isin(quarters)
                             & (forecasts["run_date"] < advice_date)]
        if forecast.empty:
            continue
        forecast = forecast[forecast["run_date"] == forecast["run_date"].max()]
        if len(forecast) < len(quarters) or forecast["from_grid_p50"].isna().any():
            continue

        effect = actual["from_grid_kwh"].sum() - forecast["from_grid_p50"].sum()
        effects.append({"id": str(item["id"]), "measured_effect_kwh": round(float(effect), 3)})

    if not effects:
        return 0
    recorded = backend.record_advice_effects(effects)
    log.info("Measured the effect of %d advice items", recorded)
    return recorded
