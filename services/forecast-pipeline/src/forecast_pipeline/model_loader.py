"""Model loader (component 'Model loader' in C4 3.5).

Loads the version of the forecast model that has the alias `production` in the model
registry. The training pipeline moves that alias only when a new version is at least as
good, so the forecast pipeline never has to choose a version itself. The model is loaded
again on every run, so a newly promoted version is used from the next evening on.
"""

import logging
from dataclasses import dataclass

import mlflow
from mlflow.exceptions import MlflowException
from mlflow.tracking import MlflowClient

from .config import Settings

log = logging.getLogger(__name__)


class NoProductionModel(RuntimeError):
    """No version of the model has the production alias yet."""


@dataclass
class ProductionModel:
    name: str
    version: str
    model: mlflow.pyfunc.PyFuncModel
    meters: list[str]               # meters the model was trained on
    data_until: str | None          # last quarter of the training data (version tag)

    @property
    def label(self) -> str:
        """Stored with every forecast (forecasts.model_version), for example ses-forecast/3."""
        return f"{self.name}/{self.version}"


def load_production(settings: Settings) -> ProductionModel:
    """The production version, loaded and ready to predict.

    Raises NoProductionModel when there is none yet, and ModelMismatch (ses_common) when
    the model was trained with other features than ses-common builds now.
    """
    mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
    client = MlflowClient(settings.mlflow_tracking_uri)
    try:
        version = client.get_model_version_by_alias(settings.model_name, settings.production_alias)
    except MlflowException as exc:
        raise NoProductionModel(
            f"No version of {settings.model_name} has the alias {settings.production_alias} "
            f"yet ({exc.error_code}); run the training pipeline first") from exc

    model = mlflow.pyfunc.load_model(f"models:/{settings.model_name}/{version.version}")
    meters = list(model.unwrap_python_model().meters)
    loaded = ProductionModel(settings.model_name, str(version.version), model, meters,
                             version.tags.get("data_until"))
    log.info("Loaded %s (alias %s, %d meters, trained on data until %s)", loaded.label,
             settings.production_alias, len(meters), loaded.data_until or "unknown")
    return loaded
