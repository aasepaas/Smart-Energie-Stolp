"""Price client: day-ahead prices per quarter from an Energy-Charts-like answer."""

from datetime import date

import httpx
import pandas as pd
import pytest

from conftest import fake_price_api
from forecast_pipeline.price_client import PriceClient, PriceError, to_quarters, to_rows
from ses_common.features import TZ, quarters_of_day

DAY = date(2026, 12, 12)


def client(transport) -> PriceClient:
    return PriceClient("https://prices.test", "NL", transport=transport)


def test_quarter_prices_in_eur_per_kwh():
    prices = client(fake_price_api({13: 50.0, 14: -10.0})).day_ahead(DAY)
    assert len(prices) == 96
    assert list(prices["ts"]) == list(quarters_of_day(DAY))
    local = prices.set_index(prices["ts"].dt.tz_convert(TZ).dt.hour)["price_eur_per_kwh"]
    assert (local.loc[13] == 0.05).all() and (local.loc[14] == -0.01).all()
    assert (local.loc[8] == 0.1).all()


def test_hourly_prices_are_spread_over_four_quarters():
    prices = client(fake_price_api({13: 50.0}, step_minutes=60)).day_ahead(DAY)
    assert len(prices) == 96
    at_13 = prices[prices["ts"].dt.tz_convert(TZ).dt.hour == 13]
    assert len(at_13) == 4 and (at_13["price_eur_per_kwh"] == 0.05).all()


def test_daylight_saving_day_has_100_quarters():
    assert len(client(fake_price_api()).day_ahead(date(2026, 10, 25))) == 100


def test_request_asks_for_one_dutch_day_in_the_bidding_zone():
    seen = []

    def handle(request):
        seen.append(dict(request.url.params))
        return httpx.Response(200, json={"unix_seconds": [], "price": [], "unit": "EUR / MWh"})

    assert client(httpx.MockTransport(handle)).day_ahead(DAY).empty
    assert seen == [{"bzn": "NL", "start": "2026-12-12", "end": "2026-12-12"}]


def test_missing_prices_and_other_days_are_left_out():
    ts = list(quarters_of_day(DAY)[:4]) + [pd.Timestamp("2026-12-13 12:00", tz="UTC")]
    prices = to_quarters([int(t.timestamp()) for t in ts], [80.0, None, 90.0, 70.0, 60.0],
                         "EUR / MWh", DAY)
    assert list(prices["price_eur_per_kwh"]) == [0.08, 0.09, 0.07]


@pytest.mark.parametrize("transport, message", [
    (fake_price_api(status=429), "too many requests"),
    (fake_price_api(status=500), "returned 500"),
    (httpx.MockTransport(lambda r: httpx.Response(200, json={"foo": 1})), "Unexpected answer"),
    (httpx.MockTransport(lambda r: httpx.Response(200, text="<html>")), "Unexpected answer"),
])
def test_errors_become_price_errors(transport, message):
    with pytest.raises(PriceError, match=message):
        client(transport).day_ahead(DAY)


def test_unreachable_api_is_a_price_error():
    def offline(request):
        raise httpx.ConnectError("no internet")
    with pytest.raises(PriceError, match="not reachable"):
        client(httpx.MockTransport(offline)).day_ahead(DAY)


def test_rows_for_the_backend_api():
    rows = to_rows(client(fake_price_api()).day_ahead(DAY))
    assert rows[0] == {"ts": "2026-12-11T23:00:00+00:00", "price_eur_per_kwh": 0.1}
