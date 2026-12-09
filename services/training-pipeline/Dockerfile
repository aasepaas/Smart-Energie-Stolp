# Ingest and training pipeline.
# packages/ses-common is passed in as an extra build context named "ses-common":
#   compose.yaml:  build.additional_contexts: {ses-common: ../packages/ses-common}
#   by hand:       docker build --build-context ses-common=packages/ses-common services/training-pipeline
FROM python:3.12-slim

# LightGBM needs OpenMP
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=ses-common pyproject.toml /app/ses-common/pyproject.toml
COPY --from=ses-common src /app/ses-common/src
COPY pyproject.toml ./
COPY src ./src
# Editable: in the dev environment src/ (and ses-common/src) are mounted over these
# folders, so changes are picked up immediately (uvicorn --reload)
RUN pip install --no-cache-dir -e /app/ses-common -e .

# Do not run as root; the weather cache must be writable for this user
RUN useradd --create-home api \
    && mkdir -p /tmp/ses-weather \
    && chown api /tmp/ses-weather
USER api

EXPOSE 8003
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8003/health')"

CMD ["uvicorn", "training_pipeline.training_orchestrator:app", "--host", "0.0.0.0", "--port", "8003"]
