"""Client for the Backend API (everything under /v1). Each service uses its own token.

    list_meters            GET   /meters
    list_readings          GET   /readings?start&end          fetched in chunks
    list_forecasts         GET   /forecasts?start&end&run_date
    list_advice            GET   /advice?start_date&end_date
    list_appliances        GET   /appliances
    list_energy_prices     GET   /energy-prices?start&end
    record_advice_effects  PATCH /advice/effects              in batches of 10,000
    add_forecasts          POST  /forecasts                   in batches of 10,000
    upsert_energy_prices   PUT   /energy-prices               in batches of 10,000
    replace_advice         PUT   /advice                      the advice of one day

Address and token are passed in by the service, which reads them from its config.py.
"""

from collections.abc import Iterable
from datetime import date, datetime

import httpx
import pandas as pd

from . import config

READING_COLUMNS = ["meter_reference", "ts", "to_grid_kwh", "from_grid_kwh"]
FORECAST_COLUMNS = ["participant_id", "ts", "run_date", "to_grid_p10", "to_grid_p50",
                    "to_grid_p90", "from_grid_p10", "from_grid_p50", "from_grid_p90",
                    "model_version"]


class BackendError(RuntimeError):
    """The Backend API is not reachable or refused the request."""

    def __init__(self, message: str, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class BackendClient:
    def __init__(self, base_url: str, token: str, timeout: float = 120,
                 transport: httpx.BaseTransport | None = None):
        if not base_url or not token:
            raise BackendError("Backend API address and service token must be set")
        self._http = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout,
                                  headers={"Authorization": f"Bearer {token}"},
                                  transport=transport)

    def _request(self, method: str, path: str, **kwargs):
        try:
            response = self._http.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise BackendError(f"Backend API not reachable ({method} {path}): {exc}") from exc
        if response.is_error:
            raise BackendError(f"{method} {path} returned {response.status_code}: "
                               f"{response.text[:300]}", response.status_code)
        return response.json()

    # ---------- reading ----------

    def list_meters(self) -> pd.DataFrame:
        """All meters with the participant they are linked to (participant_id can be empty)."""
        return pd.DataFrame(self._request("GET", "/meters"),
                            columns=["meter_reference", "participant_id"])

    def list_readings(self, start: pd.Timestamp, end: pd.Timestamp,
                      chunk: pd.Timedelta = pd.Timedelta(days=14)) -> pd.DataFrame:
        """Readings of all meters in [start, end), fetched in chunks so each answer stays small."""
        frames = []
        lo, end = pd.Timestamp(start).tz_convert("UTC"), pd.Timestamp(end).tz_convert("UTC")
        while lo < end:
            hi = min(lo + chunk, end)
            rows = self._request("GET", "/readings",
                                 params={"start": lo.isoformat(), "end": hi.isoformat()})
            if rows:
                frames.append(pd.DataFrame(rows))
            lo = hi
        if not frames:
            return pd.DataFrame(columns=READING_COLUMNS)
        df = pd.concat(frames, ignore_index=True)
        df["ts"] = pd.to_datetime(df["ts"], utc=True)
        for col in ["to_grid_kwh", "from_grid_kwh"]:
            df[col] = df[col].astype(float)  # the API sends decimals as text ("0.031")
        return df[READING_COLUMNS]

    def list_forecasts(self, start: pd.Timestamp, end: pd.Timestamp,
                       run_date: date | None = None) -> pd.DataFrame:
        params = {"start": pd.Timestamp(start).isoformat(), "end": pd.Timestamp(end).isoformat()}
        if run_date:
            params["run_date"] = run_date.isoformat()
        df = pd.DataFrame(self._request("GET", "/forecasts", params=params),
                          columns=FORECAST_COLUMNS)
        if not df.empty:
            df["ts"] = pd.to_datetime(df["ts"], utc=True)
            df["run_date"] = pd.to_datetime(df["run_date"]).dt.date
            numeric = [c for c in FORECAST_COLUMNS if "_p" in c]
            df[numeric] = df[numeric].astype(float)
        return df

    def list_advice(self, start_date: date, end_date: date) -> list[dict]:
        """Advice in [start_date, end_date], including feedback and measured effect."""
        return self._request("GET", "/advice", params={"start_date": start_date.isoformat(),
                                                       "end_date": end_date.isoformat()})

    def list_energy_prices(self, start: datetime, end: datetime) -> list[dict]:
        """Stored day-ahead prices in [start, end): [{"ts", "price_eur_per_kwh"}]."""
        return self._request("GET", "/energy-prices",
                             params={"start": start.isoformat(), "end": end.isoformat()})

    def list_appliances(self) -> list[dict]:
        """Flexible appliances per participant with their comfort window (optimizer input)."""
        return self._request("GET", "/appliances")

    # ---------- writing ----------

    def _in_batches(self, method: str, path: str, rows: Iterable[dict]) -> int:
        rows = list(rows)
        count = 0
        for i in range(0, len(rows), config.BACKEND_MAX_BATCH):
            count += self._request(method, path, json=rows[i:i + config.BACKEND_MAX_BATCH])["count"]
        return count

    def record_advice_effects(self, rows: Iterable[dict]) -> int:
        """rows: [{"id": advice id, "measured_effect_kwh": number}]; returns the number updated."""
        return self._in_batches("PATCH", "/advice/effects", rows)

    def add_forecasts(self, rows: Iterable[dict]) -> int:
        """Returns the number of new rows (a forecast that already exists is kept)."""
        return self._in_batches("POST", "/forecasts", rows)

    def upsert_energy_prices(self, rows: Iterable[dict]) -> int:
        """rows: [{"ts", "price_eur_per_kwh"}]; an existing price for a quarter is overwritten."""
        return self._in_batches("PUT", "/energy-prices", rows)

    def replace_advice(self, advice_date: date, items: Iterable[dict]) -> int:
        """The top 3 advice per participant for one day. A repeated run updates the advice
        and keeps feedback and measured effect; returns the number of advice."""
        return self._request("PUT", "/advice", json={"advice_date": advice_date.isoformat(),
                                                     "items": list(items)})["count"]
