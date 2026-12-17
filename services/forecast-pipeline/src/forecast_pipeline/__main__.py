"""Forecast pipeline from the command line.

    python -m forecast_pipeline                       forecast tomorrow now and store it
    python -m forecast_pipeline --day 2026-12-10      forecast a specific day
    python -m forecast_pipeline --dry-run             forecast, but store nothing
    python -m forecast_pipeline --csv forecast.csv    also write the forecast per meter to a CSV
    python -m forecast_pipeline --schedule            every evening at RUN_TIME (the container does this)

Uses the same settings as the service (environment variables, see config.py).
Exit code 0 when the run finished, 1 when it failed.
"""

import argparse
import json
import logging
import signal
import sys
from datetime import date

from ses_common.backend_client import BackendError
from ses_common.features import TZ, WeatherError
from ses_common.forecast_model import OUTPUT_COLUMNS, ModelMismatch

from .config import Settings
from .model_loader import NoProductionModel
from .scheduler import run_daily, run_forecast_run

log = logging.getLogger("forecast_pipeline")


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="python -m forecast_pipeline",
                                description="Forecast feed-in and consumption per participant.")
    p.add_argument("--day", type=date.fromisoformat, help="day to forecast (default: tomorrow)")
    p.add_argument("--dry-run", action="store_true", help="forecast, but store nothing")
    p.add_argument("--csv", help="also write the forecast per meter and quarter to this CSV file")
    p.add_argument("--schedule", action="store_true",
                   help="keep running and forecast every evening at RUN_TIME")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = Settings.from_env()

    if args.schedule:
        # Stop cleanly on docker stop (as PID 1, Python ignores SIGTERM without a handler)
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        log.info("Forecast pipeline started: every day at %s (%s)", settings.run_time, TZ)
        run_daily(settings)
        return

    try:
        run = run_forecast_run(settings, day=args.day, store=not args.dry_run)
    except (NoProductionModel, ModelMismatch, WeatherError, BackendError) as exc:
        log.error("Forecast run failed: %s", exc)
        sys.exit(1)
    if args.csv:
        out = run.per_meter.copy()
        out.insert(2, "ts_nl", out["ts"].dt.tz_convert(TZ).dt.strftime("%Y-%m-%d %H:%M"))
        out[OUTPUT_COLUMNS] = out[OUTPUT_COLUMNS].round(4)
        out.to_csv(args.csv, index=False)
        log.info("Forecast per meter written to %s", args.csv)
    print(json.dumps(run.summary, indent=2))


if __name__ == "__main__":
    main()
