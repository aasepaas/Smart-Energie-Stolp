"""Optimizer and ranker: appliances in their comfort window, at the best moment."""

from datetime import date, time

import pandas as pd
import pytest

from forecast_pipeline import optimizer, ranker
from forecast_pipeline.optimizer import Appliance, appliance_from_row
from ses_common.features import TZ, quarters_of_day
from ses_common.forecast_model import OUTPUT_COLUMNS

DAY = date(2026, 6, 15)
A, B = "participant-a", "participant-b"


def community(surplus_per_hour: dict[int, float] | None = None, day: date = DAY) -> pd.DataFrame:
    """Community forecast with this surplus (kWh per quarter) per local hour, else none."""
    ts = quarters_of_day(day)
    hours = ts.tz_convert(TZ).hour
    surplus = [(surplus_per_hour or {}).get(h, 0.0) for h in hours]
    df = pd.DataFrame({"ts": ts, **{c: 0.0 for c in OUTPUT_COLUMNS}})
    df["from_grid_p50"] = 1.0
    for q in ("p10", "p50", "p90"):
        df[f"to_grid_{q}"] = [1.0 + s for s in surplus]
    return df


def prices(per_hour: dict[int, float], day: date = DAY, default: float = 0.20) -> pd.DataFrame:
    ts = quarters_of_day(day)
    return pd.DataFrame({"ts": ts, "price_eur_per_kwh": [per_hour.get(h, default)
                                                         for h in ts.tz_convert(TZ).hour]})


def washing_machine(participant=A, start="09:00", end="17:00", kwh=1.0, minutes=120, id="wm"):
    return Appliance(id, participant, "washing_machine", "Wasmachine", time.fromisoformat(start),
                     time.fromisoformat(end), kwh, minutes)


def local(ts: pd.Timestamp) -> str:
    return f"{ts.tz_convert(TZ):%H:%M}"


# ---------- optimizer ----------

def test_washing_machine_runs_in_the_surplus_and_is_done_before_17():
    tl = optimizer.timeline(DAY, community({11: 0.5, 12: 0.5}))
    (plan,), unfit = optimizer.plan([washing_machine()], tl)
    assert (local(plan.start), local(plan.end)) == ("11:00", "13:00")
    assert plan.shared_kwh == pytest.approx(1.0)
    assert unfit == []


def test_surplus_after_17_is_not_used():
    tl = optimizer.timeline(DAY, community({17: 2.0, 18: 2.0}))
    (plan,), _ = optimizer.plan([washing_machine()], tl)
    assert plan.end <= pd.Timestamp("2026-06-15 17:00", tz=TZ)
    assert plan.shared_kwh == 0


def test_partly_in_the_surplus_counts_only_that_part():
    tl = optimizer.timeline(DAY, community({16: 0.5}))   # only 16:00-17:00
    (plan,), _ = optimizer.plan([washing_machine()], tl)
    assert (local(plan.start), local(plan.end)) == ("15:00", "17:00")
    assert plan.shared_kwh == pytest.approx(0.5)


def test_without_surplus_the_cheapest_window_wins():
    tl = optimizer.timeline(DAY, community(), prices({13: 0.05, 14: 0.05}))
    (plan,), _ = optimizer.plan([washing_machine()], tl)
    assert (local(plan.start), local(plan.end)) == ("13:00", "15:00")
    assert plan.cost_eur == pytest.approx(0.05)
    assert plan.savings_eur > 0


def test_surplus_outweighs_a_slightly_lower_price():
    tl = optimizer.timeline(DAY, community({11: 0.5, 12: 0.5}), prices({14: 0.15, 15: 0.15}))
    (plan,), _ = optimizer.plan([washing_machine()], tl)
    assert local(plan.start) == "11:00"


def test_appliances_do_not_share_the_same_surplus():
    tl = optimizer.timeline(DAY, community({12: 0.5}))   # 2 kWh surplus, 12:00-13:00
    big = washing_machine(kwh=2.0, minutes=60, id="one")
    other = washing_machine(participant=B, kwh=2.0, minutes=60, id="two")
    plans, _ = optimizer.plan([big, other], tl)
    assert sum(p.shared_kwh for p in plans) == pytest.approx(2.0)
    assert sorted(p.shared_kwh for p in plans) == pytest.approx([0.0, 2.0])


def test_bigger_appliance_is_planned_first():
    tl = optimizer.timeline(DAY, community({12: 0.5}))
    small = washing_machine(kwh=0.5, minutes=60, id="small")
    car = Appliance("car", B, "transport", "Elektrische auto", time(9), time(17), 2.0, 60)
    plans, _ = optimizer.plan([small, car], tl)
    assert plans[0].appliance.id == "car" and plans[0].shared_kwh == pytest.approx(2.0)


def test_window_across_midnight():
    car = Appliance("car", A, "transport", "Elektrische auto", time(22), time(7), 8.0, 480)
    tl = optimizer.timeline(DAY, community(), prices({}, default=0.2))
    (plan,), _ = optimizer.plan([car], tl)
    assert plan.start >= pd.Timestamp("2026-06-15 22:00", tz=TZ)
    assert plan.end <= pd.Timestamp("2026-06-16 07:00", tz=TZ)


def test_run_longer_than_the_window_gets_no_plan():
    tl = optimizer.timeline(DAY, community({12: 1.0}))
    plans, unfit = optimizer.plan([washing_machine(start="09:00", end="10:00")], tl)
    assert plans == [] and [a.id for a in unfit] == ["wm"]


def test_every_start_is_on_the_quarter_and_inside_the_window():
    tl = optimizer.timeline(DAY, community())
    a = washing_machine(start="09:10", end="16:50", minutes=95)
    positions = optimizer.start_positions(a, tl)
    first, last = tl.index[positions.start], tl.index[positions.stop - 1]
    assert local(first) == "09:15"
    assert last + pd.Timedelta(minutes=a.quarters * 15) <= pd.Timestamp("2026-06-15 16:50", tz=TZ)


def test_appliance_row_of_the_backend_api():
    # Like the demo washing machine in database/seed/seed_demo.py
    a = appliance_from_row({"id": "1", "participant_id": A, "category": "washing_machine",
                            "name": "Wasmachine", "power_kw": "2.00", "earliest_start": "08:00:00",
                            "latest_end": "20:00:00", "min_run_minutes": 120})
    assert (a.category, a.name, a.energy_kwh, a.quarters) == ("washing_machine", "Wasmachine", 4.0, 8)
    assert (a.earliest_start, a.latest_end) == (time(8), time(20))
    with pytest.raises(ValueError):
        appliance_from_row({"id": "2", "participant_id": A, "category": "other", "name": "Pomp",
                            "power_kw": "1.0", "earliest_start": "09:00", "latest_end": "17:00",
                            "min_run_minutes": 0})
    with pytest.raises(KeyError):
        appliance_from_row({"id": "3", "participant_id": A, "category": "other", "name": "Pomp",
                            "earliest_start": "09:00", "latest_end": "17:00", "min_run_minutes": 60})


# ---------- ranker ----------

def test_top_three_per_participant_with_impact():
    tl = optimizer.timeline(DAY, community({11: 0.5, 12: 0.5}), prices({14: 0.05}))
    appliances = [washing_machine(id=f"a{i}", kwh=kwh) for i, kwh in enumerate([4.0, 1.0, 0.4, 0.2])]
    plans, _ = optimizer.plan(appliances, tl)
    advice = ranker.rank(plans, high_kwh=1.0, medium_kwh=0.25)
    assert [a.rank for a in advice] == [1, 2, 3]
    assert [a.plan.score for a in advice] == sorted((a.plan.score for a in advice), reverse=True)
    assert advice[0].impact == "high"
    items = ranker.to_items(advice)
    assert items[0]["participant_id"] == A and items[0]["appliance_category"] == "washing_machine"
    assert items[0]["appliance_id"] == "a0"
    assert items[0]["acceptance_probability"] is None


def test_plan_that_helps_nothing_is_no_advice():
    tl = optimizer.timeline(DAY, community())            # no surplus, no prices
    plans, _ = optimizer.plan([washing_machine()], tl)
    assert ranker.rank(plans) == []


def test_price_only_advice_is_low_impact():
    tl = optimizer.timeline(DAY, community(), prices({13: 0.02, 14: 0.02}))
    plans, _ = optimizer.plan([washing_machine()], tl)
    (advice,) = ranker.rank(plans)
    assert advice.impact == "low" and advice.plan.shared_kwh == 0
    assert "cheaper than average" in ranker.describe(advice)


def test_acceptance_chance_changes_the_order():
    tl = optimizer.timeline(DAY, community({11: 0.5, 12: 0.5}))
    plans, _ = optimizer.plan([washing_machine(id="likely", kwh=0.5),
                               washing_machine(id="unlikely", kwh=1.0)], tl)
    advice = ranker.rank(plans, acceptance=lambda p: 0.9 if p.appliance.id == "likely" else 0.1)
    assert [a.plan.appliance.id for a in advice] == ["likely", "unlikely"]
    assert advice[0].acceptance_probability == 0.9
