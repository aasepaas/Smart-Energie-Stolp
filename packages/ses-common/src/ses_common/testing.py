"""Test helpers: fake weather, invented meter data and a fake Backend API.

With these, the services can be tested without internet, database or a running API.
All data here is invented.
"""

import io
import json
import zlib
from urllib.parse import parse_qs, urlparse

import httpx
import numpy as np
import pandas as pd

from . import weather


def _day_factor(day: pd.Timestamp, salt: str) -> float:
    """Fixed 'random' value 0..1 per day, so historical and forecast weather are identical."""
    return (zlib.crc32(f"{salt}{day:%Y-%m-%d}".encode()) % 1000) / 1000


def fake_weather(ts: pd.DatetimeIndex) -> pd.DataFrame:
    """Weather like Open-Meteo returns it: radiation as the mean over the quarter BEFORE ts."""
    hours = ts.hour.to_numpy() + ts.minute.to_numpy() / 60 - 0.125
    days = ts.normalize()
    sun = np.array([0.2 + 0.8 * _day_factor(d, "sun") for d in days])
    temp = np.array([5 + 15 * _day_factor(d, "temp") for d in days])
    radiation = np.clip(np.sin((hours - 6) / 12 * np.pi), 0, None) * 700 * sun
    return pd.DataFrame({"ts": ts,
                         "temperature_2m": (temp + 3 * np.sin(hours / 24 * 2 * np.pi)).round(1),
                         "shortwave_radiation": radiation.round(1)})


class _Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass


def fake_urlopen(url, timeout=None):
    """Replacement for urllib's urlopen that answers like the Open-Meteo 15-minute API."""
    q = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
    ts = pd.date_range(q["start_date"],
                       pd.Timestamp(q["end_date"]) + pd.Timedelta(hours=23, minutes=45), freq="15min")
    w = fake_weather(ts)
    data = {"time": ts.strftime("%Y-%m-%dT%H:%M").tolist(),
            **{v: w[v].tolist() for v in weather.WEATHER_VARS}}
    return _Response(json.dumps({"minutely_15": data}).encode())


def use_fake_weather(monkeypatch) -> None:
    """In a pytest test: every weather request gets fake weather."""
    monkeypatch.setattr(weather, "urlopen", fake_urlopen)


def fake_readings(meters: list[str], start: str, days: int, seed: int = 1) -> pd.DataFrame:
    """Readings that depend on the fake weather: sun gives feed-in, cold gives consumption."""
    ts = pd.date_range(pd.Timestamp(start, tz="UTC"), periods=days * 96, freq="15min")
    w = fake_weather(ts.tz_localize(None))
    frames = []
    for i, meter in enumerate(meters):
        # One generator per meter and per column: making the period longer only adds new
        # quarters and leaves the earlier ones unchanged, like a new import would
        noise_to = np.random.default_rng((seed, i, 0)).normal(0, 0.03, len(ts))
        noise_from = np.random.default_rng((seed, i, 1)).normal(0, 0.03, len(ts))
        size = 1 + i
        to_grid = np.clip(w["shortwave_radiation"].to_numpy() / 700 * 0.4 * size
                          - 0.05 + noise_to, 0, None)
        evening = ((ts.hour >= 16) & (ts.hour <= 20)).astype(float)
        from_grid = np.clip(0.05 + 0.01 * (20 - w["temperature_2m"].to_numpy()) + 0.15 * evening
                            - to_grid * 0.3 + noise_from, 0, None)
        frames.append(pd.DataFrame({"meter_reference": meter, "ts": ts,
                                    "to_grid_kwh": to_grid.round(3),
                                    "from_grid_kwh": from_grid.round(3)}))
    return pd.concat(frames, ignore_index=True)


class FakeBackend:
    """Fake Backend API for httpx.MockTransport.

    Supports GET /meters, GET /readings, GET and POST /forecasts, GET /appliances,
    PUT /energy-prices, GET and PUT /advice and PATCH /advice/effects, with the same
    request and response shapes as the real API.
    """

    def __init__(self, token: str, readings: pd.DataFrame | None = None,
                 meters: list[dict] | None = None, advice: list[dict] | None = None,
                 forecasts: list[dict] | None = None, appliances: list[dict] | None = None):
        self.token = token
        self.readings = readings if readings is not None else pd.DataFrame(
            columns=["meter_reference", "ts", "to_grid_kwh", "from_grid_kwh"])
        self.meters = meters or []
        self.advice = advice or []
        self.forecasts = forecasts or []
        self.appliances = appliances or []
        self.prices: dict[str, dict] = {}          # PUT /energy-prices, by ts
        self.advice_days: list[dict] = []          # every PUT /advice body
        self.requests: list[tuple[str, str]] = []
        self.transport = httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        if request.headers.get("Authorization") != f"Bearer {self.token}":
            return httpx.Response(401, json={"detail": "Missing or unknown service token"})
        path = request.url.path.removeprefix("/v1")
        self.requests.append((request.method, path))
        params = request.url.params

        if request.method == "GET" and path == "/meters":
            return httpx.Response(200, json=self.meters)
        if request.method == "GET" and path == "/readings":
            start, end = pd.Timestamp(params["start"]), pd.Timestamp(params["end"])
            r = self.readings[(self.readings["ts"] >= start) & (self.readings["ts"] < end)]
            return httpx.Response(200, json=[
                {"meter_reference": m, "ts": t.isoformat(), "to_grid_kwh": str(a),
                 "from_grid_kwh": str(b)} for m, t, a, b in r.itertuples(index=False)])
        if request.method == "GET" and path == "/forecasts":
            start, end = pd.Timestamp(params["start"]), pd.Timestamp(params["end"])
            rows = [f for f in self.forecasts if start <= pd.Timestamp(f["ts"]) < end
                    and ("run_date" not in params or f["run_date"] == params["run_date"])]
            return httpx.Response(200, json=rows)
        if request.method == "POST" and path == "/forecasts":
            rows = json.loads(request.content)
            self.forecasts.extend(rows)
            return httpx.Response(201, json={"count": len(rows)})
        if request.method == "GET" and path == "/appliances":
            return httpx.Response(200, json=self.appliances)
        if request.method == "GET" and path == "/energy-prices":
            start, end = (pd.Timestamp(request.url.params[k]) for k in ("start", "end"))
            return httpx.Response(200, json=[r for ts, r in sorted(self.prices.items())
                                             if start <= pd.Timestamp(ts) < end])
        if request.method == "PUT" and path == "/energy-prices":
            rows = json.loads(request.content)
            self.prices.update({r["ts"]: r for r in rows})
            return httpx.Response(200, json={"count": len(rows)})
        if request.method == "PUT" and path == "/advice":
            body = json.loads(request.content)
            self.advice_days.append(body)
            return httpx.Response(200, json={"count": len(body["items"])})
        if request.method == "GET" and path == "/advice":
            lo, hi = params["start_date"], params["end_date"]
            return httpx.Response(200, json=[a for a in self.advice if lo <= a["advice_date"] <= hi])
        if request.method == "PATCH" and path == "/advice/effects":
            rows = json.loads(request.content)
            by_id = {a["id"]: a for a in self.advice}
            updated = 0
            for row in rows:
                if row["id"] in by_id:
                    by_id[row["id"]]["measured_effect_kwh"] = str(row["measured_effect_kwh"])
                    updated += 1
            return httpx.Response(200, json={"count": updated})
        return httpx.Response(404, json={"detail": "Not Found"})
