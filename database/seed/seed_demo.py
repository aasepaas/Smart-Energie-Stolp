"""Demo data for the participant pages: participants, appliances, forecasts and advice.

The forecast and training pipelines do not exist yet. This script plays their part, and
the part of the administrator and the participants, so the web app has something to
show. It writes nothing directly into the database: every write goes through the same
API the real component will use.

    administrator   Frontend API   participants, meter links, appliances, participant accounts,
                                   tariffs for the price indication
    forecast        Backend API    reads readings and simultaneity, writes day-ahead prices,
                                   forecasts and advice
    training        Backend API    writes the measured effect of the advice
    participant     Frontend API   gives feedback on advice

Run it in the dev container AFTER importing database/seed/meter_data_4_weeks.csv:

    SES_USER_PASSWORD='<password of the demo admin>' python database/seed/seed_demo.py admin@example.org

The participant accounts get the same password, e.g. p02@example.org. Running it again
changes nothing: existing participants, appliances and accounts are kept, forecasts that
already exist are skipped and advice is replaced with the same values.
"""

from __future__ import annotations

import argparse
import csv
import os
import random
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

SEED = Path(__file__).parent
TZ = ZoneInfo("Europe/Amsterdam")
QUARTER = timedelta(minutes=15)
MODEL_VERSION = "demo-seed"
BATCH = 5000

# Appliances of the seed participants. EV and heat pump follow the flags in
# participants.csv; households get household appliances. Comfort windows are local time.
# The name is what the participant sees; it must be unique per participant.
EV = {"category": "transport", "name": "Elektrische auto", "power_kw": 7.4,
      "earliest_start": "09:00", "latest_end": "17:00", "min_run_minutes": 120}
HEAT_PUMP = {"category": "heat_pump", "name": "Warmtepomp", "power_kw": 3.0,
             "earliest_start": "08:00", "latest_end": "20:00", "min_run_minutes": 90}
WASHING_MACHINE = {"category": "washing_machine", "name": "Wasmachine", "power_kw": 2.0,
                   "earliest_start": "08:00", "latest_end": "20:00", "min_run_minutes": 120}
DISHWASHER = {"category": "dishwasher", "name": "Vaatwasser", "power_kw": 1.4,
              "earliest_start": "09:00", "latest_end": "21:00", "min_run_minutes": 120}
TUMBLE_DRYER = {"category": "tumble_dryer", "name": "Wasdroger", "power_kw": 2.5,
                "earliest_start": "10:00", "latest_end": "18:00", "min_run_minutes": 90}
WATER_HEATER = {"category": "water_heater", "name": "Elektrische boiler", "power_kw": 6.0,
                "earliest_start": "08:00", "latest_end": "18:00", "min_run_minutes": 180}
# The sports club has two heat pumps (several of one kind, told apart by name)
CLUB_HEAT_PUMPS = [
    {**HEAT_PUMP, "name": "Warmtepomp kantine", "power_kw": 8.0},
    {**HEAT_PUMP, "name": "Warmtepomp kleedkamers", "power_kw": 12.0},
]
# A custom appliance: no fixed kind, the name says what it is
POOL_PUMP = {"category": "other", "name": "Zwembadpomp", "power_kw": 1.1,
             "earliest_start": "10:00", "latest_end": "18:00", "min_run_minutes": 120}

# Tariffs for the price indication (euro per kWh), written as settings
TARIFFS = {"tariff_stolp_eur_per_kwh": 0.10, "tariff_dynamic_surcharge_eur_per_kwh": 0.16}


# ---------- Pure calculations (unit tested in test_seed_demo.py) ----------


def forecast_band(actual: list[float], index: int, factor: float) -> tuple[float, float, float]:
    """P10, P50 and P90 around a smoothed actual value (a stand-in for the model)."""
    window = actual[max(0, index - 1): index + 2]
    p50 = sum(window) / len(window) * factor
    return round(p50 * 0.7, 3), round(p50, 3), round(p50 * 1.35, 3)


@dataclass
class Window:
    start: datetime
    end: datetime
    expected_kwh: float


def best_window(quarters: list[datetime], surplus: dict[datetime, float], power_kw: float,
                earliest: time, latest: time, min_run_minutes: int) -> Window | None:
    """The window of min_run_minutes inside [earliest, latest] (local time) that can use
    the most surplus; on a tie the window with the most surplus overall (around noon).
    expected_kwh counts half of the usable surplus, because other participants are
    advised into the same surplus."""
    length = -(-min_run_minutes // 15)
    energy = power_kw / 4
    best: Window | None = None
    best_key = (-1.0, -1.0)
    for i in range(len(quarters) - length + 1):
        start, end = quarters[i], quarters[i + length - 1] + QUARTER
        local_start, local_end = start.astimezone(TZ), end.astimezone(TZ)
        if local_start.time() < earliest or local_end.time() > latest or local_end.date() != local_start.date():
            continue
        available = [max(surplus.get(q, 0.0), 0.0) for q in quarters[i:i + length]]
        key = (round(sum(min(energy, a) for a in available) / 2, 3), sum(available))
        if key > best_key:
            best, best_key = Window(start, end, key[0]), key
    return best


def impact(expected_kwh: float) -> str:
    return "high" if expected_kwh >= 3 else "medium" if expected_kwh >= 1 else "low"


def appliances_for(code: str, profile: dict) -> list[dict]:
    """Flexible appliances of a seed participant."""
    if profile["large"]:  # sports club
        return [*CLUB_HEAT_PUMPS, WATER_HEATER]
    number = int(code[1:])
    wanted = [WASHING_MACHINE]
    if "large roof" in profile["name"]:
        wanted.append(POOL_PUMP)
    if number % 2 == 0:
        wanted.append(DISHWASHER)
    if "family" in profile["name"]:
        wanted.append(TUMBLE_DRYER)
    if profile["ev"]:
        wanted.append(EV)
    if profile["heat_pump"]:
        wanted.append(HEAT_PUMP)
    return wanted


def day_ahead_price(local_hour: float, sun: float, rng: random.Random) -> float:
    """An invented day-ahead price (euro per kWh, excluding tax): peaks in the morning and
    evening, a dip around noon that is deeper on sunny days (sun 0..1), sometimes negative."""
    def bump(center: float, width: float) -> float:
        return pow(2.718, -((local_hour - center) / width) ** 2)
    price = 0.10 + 0.05 * bump(8, 1.5) + 0.09 * bump(19, 2) - 0.13 * sun * bump(13, 2.5)
    return round(price + rng.uniform(-0.008, 0.008), 5)


# ---------- API clients ----------


class Api:
    def __init__(self, base_url: str, token: str | None = None):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        self.http = httpx.Client(base_url=base_url, headers=headers, timeout=120)

    def call(self, method: str, path: str, ok: tuple[int, ...] = (200, 201, 204), **kwargs):
        response = self.http.request(method, path, **kwargs)
        if response.status_code not in ok:
            sys.exit(f"{method} {path} failed: {response.status_code} {response.text[:300]}")
        return response.json() if response.content else None


def frontend_login(base_url: str, email: str, password: str) -> Api:
    login = Api(base_url).call("POST", "/v1/auth/login", json={"email": email, "password": password})
    return Api(base_url, login["access_token"])


# ---------- Steps ----------


def load_participants() -> dict[str, dict]:
    """participants.csv grouped per participant code."""
    result: dict[str, dict] = {}
    with open(SEED / "participants.csv", newline="") as f:
        for row in csv.DictReader(f):
            entry = result.setdefault(row["participant"], {
                "name": f"{row['participant']} – {row['description']}",
                "meters": [], "ev": row["ev"] == "true", "heat_pump": row["heat_pump"] == "true",
                "large": row["connection"] == "GV",
            })
            entry["meters"].append(row["meter_reference"])
    return result


def setup_participants(admin: Api, seed: dict[str, dict], password: str) -> dict[str, str]:
    """Participants, meter links, appliances and accounts through the Frontend API.
    Returns participant code -> participant id."""
    existing = {p["name"]: p["id"] for p in admin.call("GET", "/v1/participants")}
    known_meters = {m["meter_reference"] for m in admin.call("GET", "/v1/meters")}
    missing = sorted({m for p in seed.values() for m in p["meters"]} - known_meters)
    if missing:
        sys.exit(f"Meters not found: {', '.join(missing)}. Import meter_data_4_weeks.csv first.")

    appliances = defaultdict(set)  # names per participant
    for a in admin.call("GET", "/v1/appliances"):
        appliances[a["participant_id"]].add(a["name"])

    ids: dict[str, str] = {}
    for code, p in seed.items():
        pid = existing.get(p["name"]) or admin.call("POST", "/v1/participants", json={"name": p["name"]})["id"]
        ids[code] = pid
        for meter in p["meters"]:
            admin.call("PUT", f"/v1/meters/{meter}/participant", json={"participant_id": pid})
        for appliance in appliances_for(code, p):
            if appliance["name"] not in appliances[pid]:
                admin.call("POST", "/v1/appliances", json={**appliance, "participant_id": pid})
        admin.call("POST", "/v1/users", ok=(201, 409), json={
            "email": f"{code.lower()}@example.org", "password": password,
            "role": "participant", "participant_id": pid,
            "must_change_password": False,  # demo accounts: log in with the demo password
        })
    for key, value in TARIFFS.items():
        admin.call("PUT", f"/v1/settings/{key}", json={"value": value})
    print(f"Participants: {len(ids)} with meters, appliances and accounts; tariffs set")
    return ids


def local_days(start: date, end: date) -> list[date]:
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]


def day_quarters(day: date) -> list[datetime]:
    """All quarters of a local day in UTC (92, 96 or 100 on summer time switches)."""
    start = datetime.combine(day, time(0), TZ).astimezone(ZoneInfo("UTC"))
    end = datetime.combine(day + timedelta(days=1), time(0), TZ).astimezone(ZoneInfo("UTC"))
    return [start + QUARTER * i for i in range(int((end - start) / QUARTER))]


def run_forecast_pipeline(forecast: Api, ids: dict[str, str], days: list[date]) -> list[dict]:
    """Forecasts per quarter and top 3 advice per day, written through the Backend API."""
    start = day_quarters(days[0])[0]
    end = day_quarters(days[-1])[-1] + QUARTER
    period = {"start": start.isoformat(), "end": end.isoformat()}
    meter_owner = {m["meter_reference"]: m["participant_id"] for m in forecast.call("GET", "/meters")}
    readings: dict[str, dict[datetime, list[float]]] = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
    for r in forecast.call("GET", "/readings", params=period):
        owner = meter_owner.get(r["meter_reference"])
        if owner in ids.values():
            value = readings[owner][datetime.fromisoformat(r["ts"])]
            value[0] += float(r["to_grid_kwh"])
            value[1] += float(r["from_grid_kwh"])
    community = forecast.call("GET", "/simultaneity", params=period)
    surplus = {datetime.fromisoformat(s["ts"]): float(s["total_to_grid_kwh"]) - float(s["total_from_grid_kwh"])
               for s in community}
    feed_in = {datetime.fromisoformat(s["ts"]): float(s["total_to_grid_kwh"]) for s in community}
    appliances = defaultdict(list)
    for a in forecast.call("GET", "/appliances"):
        appliances[a["participant_id"]].append(a)

    rows, prices, advice_days = [], [], []
    peak_day = max((sum(feed_in.get(q, 0.0) for q in day_quarters(d)) for d in days), default=0.0) or 1.0
    for day in days:
        quarters = day_quarters(day)
        sun = sum(feed_in.get(q, 0.0) for q in quarters) / peak_day
        price_rng = random.Random(f"price-{day}")
        for q in quarters:
            local = q.astimezone(TZ)
            prices.append({"ts": q.isoformat(),
                           "price_eur_per_kwh": day_ahead_price(local.hour + local.minute / 60, sun, price_rng)})
        items = []
        for code, pid in sorted(ids.items()):
            rng = random.Random(f"{code}-{day}")
            to_grid = [readings[pid].get(q, [0.0, 0.0])[0] for q in quarters]
            from_grid = [readings[pid].get(q, [0.0, 0.0])[1] for q in quarters]
            factor_to, factor_from = rng.uniform(0.8, 1.2), rng.uniform(0.85, 1.15)
            for i, q in enumerate(quarters):
                if q not in readings[pid]:
                    continue  # participant not active yet (joins later) or a gap
                t10, t50, t90 = forecast_band(to_grid, i, factor_to)
                f10, f50, f90 = forecast_band(from_grid, i, factor_from)
                rows.append({"participant_id": pid, "ts": q.isoformat(),
                             "run_date": (day - timedelta(days=1)).isoformat(),
                             "to_grid_p10": t10, "to_grid_p50": t50, "to_grid_p90": t90,
                             "from_grid_p10": f10, "from_grid_p50": f50, "from_grid_p90": f90,
                             "model_version": MODEL_VERSION})
            windows = []
            for a in appliances[pid]:
                window = best_window(quarters, surplus, float(a["power_kw"]),
                                     time.fromisoformat(a["earliest_start"]),
                                     time.fromisoformat(a["latest_end"]), a["min_run_minutes"])
                if window and window.expected_kwh >= 0.2:
                    windows.append((window, a))
            windows.sort(key=lambda w: -w[0].expected_kwh)
            for rank, (window, a) in enumerate(windows[:3], start=1):
                items.append({"participant_id": pid, "rank": rank, "appliance_category": a["category"],
                              "appliance_id": a["id"],
                              "suggested_start": window.start.isoformat(),
                              "suggested_end": window.end.isoformat(),
                              "impact": impact(window.expected_kwh),
                              "expected_shared_kwh": window.expected_kwh,
                              "acceptance_probability": round(rng.uniform(0.5, 0.85), 3)})
        if items:
            forecast.call("PUT", "/advice", json={"advice_date": day.isoformat(), "items": items})
            advice_days.append(day)

    for i in range(0, len(prices), BATCH):
        forecast.call("PUT", "/energy-prices", json=prices[i:i + BATCH])
    for i in range(0, len(rows), BATCH):
        forecast.call("POST", "/forecasts", json=rows[i:i + BATCH])
    print(f"Prices: {len(prices)} quarters; forecasts: {len(rows)} quarters; advice on {len(advice_days)} days")
    return rows


def respond_and_measure(frontend_url: str, training: Api, ids: dict[str, str], days: list[date],
                        password: str) -> None:
    """Participants react to their advice (Frontend API); the training pipeline measures
    the effect (Backend API). The last day stays open: that is 'tomorrow' in the demo."""
    advice = training.call("GET", "/advice", params={"start_date": days[0].isoformat(),
                                                     "end_date": days[-1].isoformat()})
    by_participant = defaultdict(list)
    for a in advice:
        if a["participant_id"] in ids.values() and a["advice_date"] < days[-1].isoformat():
            by_participant[a["participant_id"]].append(a)

    effects, answered = [], 0
    for code, pid in sorted(ids.items()):
        if not by_participant[pid]:
            continue
        participant = frontend_login(frontend_url, f"{code.lower()}@example.org", password)
        for a in by_participant[pid]:
            rng = random.Random(f"feedback-{a['id']}")
            roll = rng.random()
            feedback = "accepted" if roll < 0.55 else "rejected" if roll < 0.8 else None
            if feedback:
                participant.call("PUT", f"/v1/advice/{a['id']}/feedback", json={"feedback": feedback})
                answered += 1
            expected = float(a["expected_shared_kwh"])
            share = rng.uniform(0.6, 1.1) if feedback == "accepted" else rng.uniform(0.0, 0.2)
            effects.append({"id": a["id"], "measured_effect_kwh": round(expected * share, 3)})
    if effects:
        training.call("PATCH", "/advice/effects", json=effects)
    print(f"Feedback on {answered} advice, measured effect of {len(effects)} advice")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Demo data for the participant pages")
    parser.add_argument("admin_email", help="administrator account (python -m frontend_api.create_user)")
    parser.add_argument("--start", type=date.fromisoformat, default=date(2026, 3, 16),
                        help="first local day (default: start of the seed data)")
    parser.add_argument("--end", type=date.fromisoformat, default=date(2026, 4, 12),
                        help="last local day (default: end of the seed data)")
    args = parser.parse_args(argv)

    password = os.environ.get("SES_USER_PASSWORD")
    if not password:
        parser.error("set SES_USER_PASSWORD to the password of the admin account")
    frontend_url = os.environ.get("FRONTEND_API_URL", "http://frontend-api:8002")
    backend_url = os.environ.get("BACKEND_API_URL", "http://backend-api:8001/v1")

    admin = frontend_login(frontend_url, args.admin_email, password)
    ids = setup_participants(admin, load_participants(), password)
    days = local_days(args.start, args.end)
    run_forecast_pipeline(Api(backend_url, os.environ["SES_TOKEN_FORECAST"]), ids, days)
    respond_and_measure(frontend_url, Api(backend_url, os.environ["SES_TOKEN_TRAINING"]), ids, days, password)
    return 0


if __name__ == "__main__":
    sys.exit(main())
