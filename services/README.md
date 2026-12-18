# Services

De backend-containers van SES, allemaal in Python. Elke map is een eigen Docker-container met een eigen `pyproject.toml`, `Dockerfile` en `tests/`.

| Map | Container | Rol |
| --- | --- | --- |
| `frontend-api/` | Frontend API | enige ingang voor de web app |
| `backend-api/` | Backend API | interne API tussen services en database |
| `processing-service/` | Data processing service | CSV importeren en gelijktijdigheid berekenen |
| `training-pipeline/` | Ingest and training pipeline | measures the effect of advice and retrains the LightGBM model after every import |
| `forecast-pipeline/` | Forecast pipeline | forecasts tomorrow per participant every evening with the production model, fetches the day-ahead prices and makes the top 3 advice per participant |

Gedeelde code (backend client, datamodellen, configuratie) staat in `packages/ses-common/`.
