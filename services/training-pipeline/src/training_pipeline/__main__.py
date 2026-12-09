"""Run one training run now, without the API (handy in the dev container).

    python -m training_pipeline
    ses-train

Uses the same settings as the service (environment variables, see config.py).
Exit code 0 when the run finished, 1 when it failed.
"""

import json
import logging
import sys

from ses_common.backend_client import BackendError
from ses_common.features import WeatherError

from .config import Settings
from .training_orchestrator import run_training_run


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        result = run_training_run(Settings.from_env())
    except (BackendError, WeatherError, ValueError) as exc:
        logging.getLogger("training_pipeline").error("Training run failed: %s", exc)
        sys.exit(1)
    summary = {k: result[k] for k in ("version", "promoted", "reason", "effects_measured",
                                      "data_from", "data_until", "holdout_start")}
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
