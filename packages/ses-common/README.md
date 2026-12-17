# ses-common

Shared Python package for the backend containers, so the same code is not written again in
every service. Installed in the dev container by `post-create.sh` (`pip install -e packages/ses-common`).

| Module | Content | Used by |
| --- | --- | --- |
| `backend_client.py` | Client for the Backend API (`/v1`): meters, readings, forecasts, appliances, energy prices, advice, effects | training pipeline, forecast pipeline, later processing |
| `weather.py` | Open-Meteo weather per quarter hour (`temperature_2m`, `shortwave_radiation`), radiation shifted to the start of the quarter | via `features.py` |
| `features.py` | Calendar, weather and meter-profile features, `quarters_of_day` | training and forecast pipeline |
| `forecast_model.py` | The LightGBM forecast model (P10/P50/P90) as an MLflow pyfunc model: logging, loading, predicting | training and forecast pipeline |
| `mlflow_entry.py` | Entry point MLflow stores with the model ("models from code", no pickle) | MLflow |
| `config.py` | Weather location and Open-Meteo addresses, from environment variables | |
| `testing.py` | Fake weather, invented meter data and a fake Backend API for tests | tests |

Planned, not built yet: `db.py` (connection pool for both APIs), `schemas.py`, `timeutils.py`.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `WEATHER_LATITUDE`, `WEATHER_LONGITUDE` | `52.08`, `4.55` | Location of the Energie Stolp (Benthuizen) |
| `OPEN_METEO_FORECAST_URL` | `https://api.open-meteo.com/v1/forecast` | Weather forecast |
| `OPEN_METEO_HISTORICAL_URL` | `https://historical-forecast-api.open-meteo.com/v1/forecast` | Archived forecasts, for training |
| `WEATHER_TIMEOUT` | `60` | Seconds per weather request |

## The model contract

```python
import mlflow

model = mlflow.pyfunc.load_model("models:/ses-forecast@production")
forecast = model.predict(quarters)
```

- Input `quarters`: `meter_reference`, `ts` (UTC, start of the quarter), `temperature_2m`, `shortwave_radiation`.
- Output per row: `to_grid_p10`, `to_grid_p50`, `to_grid_p90`, `from_grid_p10`, `from_grid_p50`, `from_grid_p90` in kWh, never negative, P10 ≤ P50 ≤ P90.
- Loading fails with `ModelMismatch` when the model was trained with other features than this version builds.

## Tests

```bash
cd packages/ses-common && pytest -v
```
