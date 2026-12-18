# Forecast pipeline.
# packages/ses-common is passed in as an extra build context named "ses-common":
#   compose.yaml:  build.additional_contexts: {ses-common: ../packages/ses-common}
#   by hand:       docker build --build-context ses-common=packages/ses-common services/forecast-pipeline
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
# Editable: in the dev environment src/ (and ses-common/src) are mounted over these folders
RUN pip install --no-cache-dir -e /app/ses-common -e .

# Do not run as root
RUN useradd --create-home app
USER app

# No HTTP server: the schedule loop touches a heartbeat file at least every 5 minutes,
# so the container is unhealthy when the file is older than 10 minutes
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import os, sys, time; sys.exit(time.time() - os.path.getmtime('/tmp/forecast-pipeline.alive') > 600)"

CMD ["python", "-m", "forecast_pipeline", "--schedule"]
