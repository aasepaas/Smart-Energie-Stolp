# Model registry: MLflow tracking server and model registry.
# Runs, scores and model versions are stored in /mlflow (SQLite plus artifact files),
# which is a named volume in compose.yaml.
FROM python:3.12-slim

# Same version as the MLflow client in packages/ses-common
RUN pip install --no-cache-dir "mlflow==3.16.1"

# Do not run as root. /mlflow is created here with the right owner, so a new named
# volume mounted on it is writable for this user.
RUN useradd --create-home mlflow \
    && mkdir -p /mlflow/artifacts \
    && chown -R mlflow /mlflow
USER mlflow
WORKDIR /mlflow

ENV MLFLOW_DISABLE_TELEMETRY=true \
    MLFLOW_PORT=5000 \
    MLFLOW_ALLOWED_HOSTS="mlflow,mlflow:*,localhost,localhost:*,127.0.0.1:*"

EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=10 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:5000/health')"

# --serve-artifacts: clients upload and download model files through this server,
# so the other containers need no access to the volume.
# exec: mlflow becomes process 1 and stops cleanly on docker stop.
CMD exec mlflow server \
    --host 0.0.0.0 \
    --port "$MLFLOW_PORT" \
    --backend-store-uri sqlite:////mlflow/mlflow.db \
    --artifacts-destination /mlflow/artifacts \
    --serve-artifacts \
    --allowed-hosts "$MLFLOW_ALLOWED_HOSTS"
