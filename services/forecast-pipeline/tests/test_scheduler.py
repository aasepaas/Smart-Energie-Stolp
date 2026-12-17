"""The evening schedule: when the next run is, and that a failed run does not stop the loop."""

from datetime import datetime, time, timedelta, timezone

import pytest

from forecast_pipeline import scheduler
from forecast_pipeline.config import Settings
from forecast_pipeline.scheduler import ZONE, next_run_at

RUN_TIME = time(20, 0)


def local(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=ZONE)


@pytest.mark.parametrize("now, expected", [
    ("2026-12-08 19:59", "2026-12-08 20:00"),   # later today
    ("2026-12-08 20:00", "2026-12-09 20:00"),   # just ran: tomorrow
    ("2026-12-08 23:30", "2026-12-09 20:00"),
])
def test_next_run_is_the_next_evening(now, expected):
    assert next_run_at(local(now).astimezone(timezone.utc), RUN_TIME) == local(expected)


def test_next_run_follows_daylight_saving_time():
    # The night of 28 to 29 March 2026 the clock goes forward: 20:00 is then 18:00 UTC
    at = next_run_at(local("2026-03-28 21:00").astimezone(timezone.utc), RUN_TIME)
    assert at.astimezone(timezone.utc) == datetime(2026, 3, 29, 18, 0, tzinfo=timezone.utc)
    assert at.utcoffset() == timedelta(hours=2)


def test_run_time_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv("RUN_TIME", "21:30")
    monkeypatch.setenv("SES_TOKEN_FORECAST", "token")
    settings = Settings.from_env()
    assert settings.run_time == time(21, 30)
    assert settings.backend_token == "token"


def test_a_failed_run_does_not_stop_the_schedule(monkeypatch, tmp_path):
    calls = []

    def run(settings):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("Open-Meteo is down")
        raise KeyboardInterrupt  # stops the endless loop in the test

    monkeypatch.setattr(scheduler, "run_forecast_run", run)
    monkeypatch.setattr(scheduler, "next_run_at", lambda now, run_time: now - timedelta(seconds=1))
    heartbeat = tmp_path / "alive"
    with pytest.raises(KeyboardInterrupt):
        scheduler.run_daily(Settings(heartbeat_file=str(heartbeat)))
    assert len(calls) == 2
    assert heartbeat.exists()  # the Docker healthcheck looks at this file
