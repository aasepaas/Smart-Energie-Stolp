"""Optimizer (component 'Optimizer' in C4 3.5).

Plans every flexible appliance of every participant at the best moment of tomorrow. An
appliance (table participant_appliances) has a comfort window, a power and a run time,
for example: "the washing machine may start at 08:00, must be done by 20:00, runs 120
minutes at 2.0 kW", so it uses 2.0 x 2 = 4 kWh. Every start on the quarter hour that ends
in time is a candidate (here 08:00 up to and including 18:00).

A candidate scores:

    shared kWh                the part of its consumption that the expected surplus of
                              the community (feed-in minus consumption) can cover,
                              quarter by quarter; the energy is spread evenly over the run
    + price_weight x savings  euros cheaper than starting at an average moment in the
                              window, at the day-ahead price; the price only adds a small
                              weight, and decides when there is no surplus (winter, night)

Appliances compete for the same surplus: two washing machines cannot both use the same
kWh. The planner therefore works greedily: it plans the appliance with the best candidate
first, takes the surplus it uses away, and plans the rest again. That is no exact optimum
(the C4 model mentions an MILP with PuLP), but with tens of appliances and 96 quarters it
is fast, needs no solver and every advice is easy to explain.

The surplus is two days long: a comfort window may cross midnight (an electric car from
22:00 to 07:00), so it can run into the day after. There is no forecast for that day yet, so it counts
as no surplus, and its quarters without a price count at the average price.
"""

import logging
import math
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

import numpy as np
import pandas as pd

from ses_common.features import TZ

log = logging.getLogger("forecast_pipeline")
QUARTER = pd.Timedelta(minutes=15)


@dataclass(frozen=True)
class Appliance:
    id: str
    participant_id: str
    category: str              # the kind, for example washing_machine, transport or other
    name: str                  # what the participant calls it, for example Wasmachine boven
    earliest_start: time       # may start from (local time)
    latest_end: time           # must be done by (local time); before earliest_start = the next day
    energy_kwh: float          # power_kw x run time
    runtime_minutes: int       # min_run_minutes: one run, without a break

    @property
    def quarters(self) -> int:
        return max(1, math.ceil(self.runtime_minutes / 15))

    @property
    def window(self) -> str:
        return f"{self.earliest_start:%H:%M}-{self.latest_end:%H:%M}"


def _as_time(value) -> time:
    return value if isinstance(value, time) else time.fromisoformat(str(value))


def appliance_from_row(row: dict) -> Appliance:
    """One row of GET /v1/appliances: id, participant_id, category, name, power_kw,
    earliest_start, latest_end and min_run_minutes. The energy of one run is the power
    times the run time."""
    runtime = int(row["min_run_minutes"])
    power = float(row["power_kw"])
    if runtime <= 0:
        raise ValueError("min_run_minutes must be above 0")
    if power < 0:
        raise ValueError("negative power_kw")
    return Appliance(id=str(row["id"]), participant_id=str(row["participant_id"]),
                     category=str(row["category"]), name=str(row.get("name") or row["category"]),
                     earliest_start=_as_time(row["earliest_start"]),
                     latest_end=_as_time(row["latest_end"]),
                     energy_kwh=power * runtime / 60, runtime_minutes=runtime)


@dataclass
class Timeline:
    """Surplus and price per quarter, from local midnight of the day for two days."""
    day: date
    index: pd.DatetimeIndex          # UTC, start of each quarter
    surplus: np.ndarray              # kWh, never below 0
    price: np.ndarray | None         # EUR/kWh; None when there are no prices


def timeline(day: date, community: pd.DataFrame, prices: pd.DataFrame | None = None,
             feed_in: str = "to_grid_p10", consumption: str = "from_grid_p50") -> Timeline:
    """community: per quarter the summed forecast of all meters (forecaster.community)."""
    index = pd.date_range(pd.Timestamp(day, tz=TZ), pd.Timestamp(day + timedelta(days=2), tz=TZ),
                          freq="15min", inclusive="left").tz_convert("UTC")
    total = community.set_index("ts")
    surplus = (total[feed_in] - total[consumption]).clip(lower=0).reindex(index, fill_value=0.0)
    price = None
    if prices is not None and not prices.empty:
        known = prices.set_index("ts")["price_eur_per_kwh"].astype(float).reindex(index)
        price = known.fillna(known.mean()).to_numpy()
    return Timeline(day, index, surplus.to_numpy(dtype=float), price)


def _local(day: date, at: time) -> pd.Timestamp:
    # A time that does not exist or occurs twice when the clock changes is shifted forward
    return pd.Timestamp(datetime.combine(day, at)).tz_localize(
        TZ, nonexistent="shift_forward", ambiguous=True)


def start_positions(a: Appliance, tl: Timeline) -> range:
    """Positions in tl.index where `a` can start and still be done in time (may be empty)."""
    end_day = tl.day if a.latest_end > a.earliest_start else tl.day + timedelta(days=1)
    first = math.ceil((_local(tl.day, a.earliest_start) - tl.index[0]) / QUARTER)
    stop = math.floor((_local(end_day, a.latest_end) - tl.index[0]) / QUARTER)
    return range(max(first, 0), stop - a.quarters + 1)


@dataclass
class Plan:
    appliance: Appliance
    start: pd.Timestamp        # UTC
    end: pd.Timestamp          # UTC, start + run time
    shared_kwh: float          # expected to be covered by local surplus
    cost_eur: float | None     # at the day-ahead price; None without prices
    savings_eur: float         # cheaper than starting at an average moment in the window
    score: float


def best_start(a: Appliance, positions: range, tl: Timeline, surplus: np.ndarray,
               price_weight: float) -> Plan:
    """The best start in `positions`, against the surplus that is still free."""
    n = a.quarters
    load = a.energy_kwh / n
    starts = np.arange(positions.start, positions.stop)
    window = np.ones(n)
    shared = np.convolve(np.minimum(load, surplus), window, "valid")[starts]
    if tl.price is not None:
        cost = load * np.convolve(tl.price, window, "valid")[starts]
        savings = cost.mean() - cost
    else:
        cost, savings = None, np.zeros(len(starts))
    score = shared + price_weight * savings
    i = int(np.argmax(score))  # on a tie: the earliest start
    start = tl.index[starts[i]]
    return Plan(a, start, start + pd.Timedelta(minutes=a.runtime_minutes),
                float(shared[i]), None if cost is None else float(cost[i]),
                float(savings[i]), float(score[i]))


def plan(appliances: list[Appliance], tl: Timeline,
         price_weight: float = 1.0) -> tuple[list[Plan], list[Appliance]]:
    """Plans all appliances greedily (see the module text).

    Returns the plans, best first, and the appliances whose run does not fit in their own
    window (for example 3 hours between 09:00 and 11:00); those get no advice.
    """
    todo, unfit = [], []
    for a in appliances:
        positions = start_positions(a, tl)
        (todo if len(positions) else unfit).append((a, positions))
    if unfit:
        log.warning("%d appliance(s) do not fit in their own window and get no advice: %s",
                    len(unfit), ", ".join(f"{a.name} {a.window} {a.runtime_minutes} min "
                                          f"(participant {a.participant_id})" for a, _ in unfit))

    free = tl.surplus.copy()
    plans = []
    while todo:
        candidates = [best_start(a, positions, tl, free, price_weight) for a, positions in todo]
        i = max(range(len(candidates)), key=lambda k: candidates[k].score)
        chosen = candidates[i]
        plans.append(chosen)
        todo.pop(i)
        # The surplus this appliance uses is no longer free for the others
        p = tl.index.get_loc(chosen.start)
        n = chosen.appliance.quarters
        load = chosen.appliance.energy_kwh / n
        free[p:p + n] -= np.minimum(load, free[p:p + n])
    return plans, [a for a, _ in unfit]
