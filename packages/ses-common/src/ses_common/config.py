"""Settings of ses-common, from environment variables (with defaults for Benthuizen)."""

import os

# Location of the Energie Stolp in Benthuizen, used for the weather
WEATHER_LATITUDE = float(os.environ.get("WEATHER_LATITUDE", "52.08"))
WEATHER_LONGITUDE = float(os.environ.get("WEATHER_LONGITUDE", "4.55"))

# Open-Meteo: forecast for the coming days, and archived forecasts for training
OPEN_METEO_FORECAST_URL = os.environ.get(
    "OPEN_METEO_FORECAST_URL", "https://api.open-meteo.com/v1/forecast")
OPEN_METEO_HISTORICAL_URL = os.environ.get(
    "OPEN_METEO_HISTORICAL_URL", "https://historical-forecast-api.open-meteo.com/v1/forecast")
WEATHER_TIMEOUT = float(os.environ.get("WEATHER_TIMEOUT", "60"))

# The Backend API accepts at most 10,000 rows per write request
BACKEND_MAX_BATCH = 10_000
