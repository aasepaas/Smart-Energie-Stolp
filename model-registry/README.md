# Model registry

Container **Model registry**: MLflow tracking server and model registry, with model versions,
training runs and test scores. Built from the `Dockerfile` in this folder (MLflow 3.16.1).

- The training pipeline logs runs in experiment `ses-training` and registers versions of the model `ses-forecast`.
- The forecast pipeline only loads the version with the alias `production`: `models:/ses-forecast@production`.

## How it runs

| | |
| --- | --- |
| In the dev container | Starts automatically (`mlflow` in `runServices`); the other services wait for its healthcheck |
| Address for the services | `http://mlflow:5000` (`MLFLOW_TRACKING_URI`) |
| Address in your browser | http://localhost:5000 |
| Storage | `/mlflow` in the named volume `ses-dev_model-registry-data`: `mlflow.db` (SQLite) and `artifacts/` |
| Model files | Uploaded and downloaded through the server (`--serve-artifacts`), so no other container needs the volume |
| User | Runs as the non-root user `mlflow` |
| Healthcheck | `GET /health` every 10 seconds |

Logs:

```bash
docker compose -p ses-dev logs -f mlflow
```

## Promoting or rolling back by hand

MLflow UI → **Models** → `ses-forecast` → open a version → **Aliases** → add `production`.
The alias moves to that version; the forecast pipeline uses it from its next run.

## Starting over

The old volume `ses-dev_mlflow-data` (from before this Dockerfile) is no longer used, because its
files belong to root. Remove it with `docker volume rm ses-dev_mlflow-data`.
To empty the registry: close the dev container, `docker volume rm ses-dev_model-registry-data`,
and **Rebuild and Reopen in Container**.
