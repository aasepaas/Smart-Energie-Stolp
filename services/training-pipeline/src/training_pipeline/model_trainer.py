"""Model trainer (component 'Model trainer' in C4 3.4).

Trains LightGBM as quantile forecasters: per target (feed-in to_grid_kwh, consumption
from_grid_kwh) one booster per quantile (P10, P50, P90), so six boosters in total.
"""

import lightgbm as lgb
import pandas as pd

from ses_common.features import TARGETS
from ses_common.forecast_model import QUANTILES, Boosters, to_model_input

# Hyperparameters of LightGBM. Tuning on a validation period did not improve the
# result on the test period, so these defaults are used.
#   n_estimators       number of trees
#   learning_rate      how much each new tree may correct
#   num_leaves         how complex one tree may be
#   min_child_samples  minimum number of quarters per leaf
#   colsample_bytree   share of the features per tree (1.0 = all)
#   subsample          share of the rows per tree (only with subsample_freq >= 1)
#   reg_lambda         L2 penalty on large leaf values
DEFAULT_PARAMS = {
    "n_estimators": 400,
    "learning_rate": 0.05,
    "num_leaves": 63,
    "min_child_samples": 100,
    "colsample_bytree": 1.0,
    "subsample": 1.0,
    "subsample_freq": 0,
    "reg_lambda": 0.0,
}


def train_boosters(train: pd.DataFrame, meters: list[str], params: dict | None = None) -> Boosters:
    """Trains the six boosters on a training set with features (see feature_builder)."""
    params = params or DEFAULT_PARAMS
    X = to_model_input(train, meters)
    boosters = {}
    for target in TARGETS:
        for name, alpha in QUANTILES.items():
            model = lgb.LGBMRegressor(objective="quantile", alpha=alpha, verbose=-1, **params)
            model.fit(X, train[target], categorical_feature=["meter_reference"])
            boosters[(target, name)] = model.booster_
    return boosters
