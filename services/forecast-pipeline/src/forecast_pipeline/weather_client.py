"""Weather client (component 'Weather client' in C4 3.5).

Weather forecast per quarter hour from Open-Meteo for the day that is forecast. It uses
ses_common.weather, the same code the training pipeline uses for the archived forecasts,
so the variables (temperature_2m, shortwave_radiation) and the time alignment are exactly
the same as during training: ts is the start of the quarter, and radiation that Open-Meteo
averages over the quarter before its timestamp is moved 15 minutes back.

Without weather there is no forecast: WeatherError stops the run.
"""

import logging

import pandas as pd

from ses_common import config
from ses_common.features import weather_forecast
from ses_common.weather import WEATHER_VARS

log = logging.getLogger(__name__)


def forecast_for(quarters: pd.DatetimeIndex) -> pd.DataFrame:
    """Weather for the given quarters (UTC): columns ts and the weather variables."""
    weather = weather_forecast(quarters)
    log.info("Weather forecast for %d quarters at %.2f, %.2f (%s)", len(weather),
             config.WEATHER_LATITUDE, config.WEATHER_LONGITUDE, ", ".join(WEATHER_VARS))
    return weather
