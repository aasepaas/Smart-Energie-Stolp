"""Unit tests of the calculations in seed_demo.py (no API or database needed)."""

from datetime import date, time
from zoneinfo import ZoneInfo

import pytest

pytest.importorskip("httpx")

import random  # noqa: E402

from seed_demo import (appliances_for, best_window, day_ahead_price, day_quarters,  # noqa: E402
                       forecast_band, impact)


def test_day_quarters_follow_local_days():
    assert len(day_quarters(date(2026, 3, 16))) == 96
    assert len(day_quarters(date(2026, 3, 29))) == 92  # summer time starts
    assert len(day_quarters(date(2026, 10, 25))) == 100  # summer time ends
    assert day_quarters(date(2026, 3, 16))[0].isoformat() == "2026-03-15T23:00:00+00:00"


def test_forecast_band_is_ordered_around_smoothed_actual():
    p10, p50, p90 = forecast_band([1.0, 2.0, 3.0], 1, 1.0)
    assert (p10, p50, p90) == (1.4, 2.0, 2.7)
    assert forecast_band([0.0, 0.0], 0, 1.1) == (0.0, 0.0, 0.0)


def test_best_window_stays_inside_comfort_window_and_follows_surplus():
    quarters = day_quarters(date(2026, 4, 1))  # summer time: local = UTC + 2
    surplus = {q: 0.0 for q in quarters}
    for q in quarters[52:60]:  # 13:00-15:00 local
        surplus[q] = 4.0
    window = best_window(quarters, surplus, 7.4, time(9), time(17), 120)
    assert window is not None
    assert window.start.isoformat() == "2026-04-01T11:00:00+00:00"  # 13:00 local
    assert window.end.isoformat() == "2026-04-01T13:00:00+00:00"
    assert window.expected_kwh == pytest.approx(8 * 1.85 / 2)


def test_best_window_prefers_the_largest_surplus_on_a_tie():
    quarters = day_quarters(date(2026, 4, 1))
    # enough surplus everywhere between 09:00 and 17:00 local, the most at 12:00-14:00
    surplus = {q: 2.0 for q in quarters[36:68]}
    for q in quarters[48:56]:
        surplus[q] = 6.0
    window = best_window(quarters, surplus, 7.4, time(9), time(17), 120)
    assert window.start.astimezone(ZoneInfo("Europe/Amsterdam")).time() == time(12)


def test_best_window_respects_latest_end():
    quarters = day_quarters(date(2026, 4, 1))
    surplus = {q: 5.0 for q in quarters[68:76]}  # 17:00-19:00 local, outside the window
    window = best_window(quarters, surplus, 3.0, time(8), time(17), 90)
    assert window is not None and window.expected_kwh == 0
    local_end = window.end.astimezone(ZoneInfo("Europe/Amsterdam")).time()
    assert local_end <= time(17)


def test_impact_classes():
    assert [impact(3.5), impact(1.0), impact(0.4)] == ["high", "medium", "low"]


def test_appliances_per_profile():
    family = {"name": "P02 – family, EV and heat pump", "ev": True, "heat_pump": True, "large": False}
    single = {"name": "P11 – single, small roof", "ev": False, "heat_pump": False, "large": False}
    big_roof = {"name": "P09 – family, large roof", "ev": False, "heat_pump": True, "large": False}
    club = {"name": "P20 – sports club", "ev": False, "heat_pump": True, "large": True}
    assert [a["category"] for a in appliances_for("P02", family)] == [
        "washing_machine", "dishwasher", "tumble_dryer", "transport", "heat_pump"]
    assert [a["name"] for a in appliances_for("P11", single)] == ["Wasmachine"]
    assert ("other", "Zwembadpomp") in [(a["category"], a["name"]) for a in appliances_for("P09", big_roof)]
    # two heat pumps, told apart by name
    assert [(a["category"], a["name"]) for a in appliances_for("P20", club)] == [
        ("heat_pump", "Warmtepomp kantine"), ("heat_pump", "Warmtepomp kleedkamers"),
        ("water_heater", "Elektrische boiler")]
    for profile, code in [(family, "P02"), (single, "P11"), (big_roof, "P09"), (club, "P20")]:
        names = [a["name"] for a in appliances_for(code, profile)]
        assert len(names) == len(set(names))


def test_day_ahead_price_dips_at_noon_on_sunny_days():
    rng = random.Random(1)
    evening, cloudy_noon, sunny_noon = (day_ahead_price(19, 1.0, rng), day_ahead_price(13, 0.0, rng),
                                        day_ahead_price(13, 1.0, rng))
    assert sunny_noon < cloudy_noon < evening
    assert sunny_noon < 0.0
