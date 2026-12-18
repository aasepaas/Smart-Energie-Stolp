"""Model evaluator: hold-out choice, pinball loss and the promotion decision."""

import numpy as np
import pandas as pd

from training_pipeline.config import Settings
from training_pipeline.model_evaluator import (Holdout, ProductionModel, choose_holdout, decide,
                                               pinball_loss)

END = pd.Timestamp("2026-10-09 23:45", tz="UTC")
GOOD = {"to_grid_kwh_improvement": 0.28, "to_grid_kwh_coverage_p10_p90": 0.85,
        "to_grid_kwh_pinball": 0.050, "from_grid_kwh_improvement": 0.06,
        "from_grid_kwh_coverage_p10_p90": 0.75, "from_grid_kwh_pinball": 0.080}


def production(data_until="2026-09-08 23:45"):
    return ProductionModel("3", pd.Timestamp(data_until, tz="UTC") if data_until else None, object())


def test_pinball_loss():
    y = np.array([1.0, 1.0])
    assert pinball_loss(y, np.array([1.0, 1.0]), 0.1) == 0
    # under-forecast by 1 at P90 costs 0.9, over-forecast by 1 at P90 costs 0.1
    assert pinball_loss(np.array([2.0]), np.array([1.0]), 0.9) == 0.9
    assert np.isclose(pinball_loss(np.array([0.0]), np.array([1.0]), 0.9), 0.1)


def test_holdout_without_production_is_the_last_days():
    holdout = choose_holdout(END, Settings(holdout_days=60), None)
    assert holdout.start == pd.Timestamp("2026-08-10", tz="UTC") and holdout.comparable


def test_holdout_starts_after_production_data():
    holdout = choose_holdout(END, Settings(holdout_days=60), production())
    assert holdout.start == pd.Timestamp("2026-09-09", tz="UTC") and holdout.comparable


def test_too_little_new_data_is_not_comparable():
    holdout = choose_holdout(END, Settings(holdout_days=60, min_holdout_days=14),
                             production("2026-10-01 23:45"))
    assert not holdout.comparable and "8.0 days" in holdout.note


def test_decisions():
    s = Settings()
    ok = Holdout(pd.Timestamp("2026-09-09", tz="UTC"), True)
    assert decide(GOOD, None, None, ok, s)[0]
    assert not decide({**GOOD, "from_grid_kwh_improvement": -0.01}, None, None, ok, s)[0]
    assert not decide({**GOOD, "to_grid_kwh_coverage_p10_p90": 0.99}, None, None, ok, s)[0]
    # 0.5 % worse than production is within the 1 % tolerance, 5 % worse is not
    assert decide(GOOD, {**GOOD, "to_grid_kwh_pinball": 0.050 / 1.005}, production(), ok, s)[0]
    promote, reason = decide(GOOD, {**GOOD, "to_grid_kwh_pinball": 0.050 / 1.05}, production(), ok, s)
    assert not promote and "pinball" in reason
    assert not decide(GOOD, None, production(), Holdout(ok.start, False, "old data"), s)[0]
