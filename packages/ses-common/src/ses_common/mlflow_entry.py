"""Entry point of the MLflow model ("models from code").

MLflow stores this file with the model and runs it when the model is loaded, so the
model is not stored as a pickle. Requires ses-common to be installed.
"""

import mlflow

from ses_common.forecast_model import SesForecastModel

mlflow.models.set_model(SesForecastModel())
