"""Integration test of the Frontend API against a real database.

Requires the database with migrations 0001 (schema, roles and row-level security)
and 0002 (roles viewer and superadmin).
The test creates its own data (two participants in June 2098) through a superuser
connection and removes it afterwards.

    SES_DB_URL=postgresql://ses:ses@db:5432/ses \
    FRONTEND_DATABASE_URL=postgresql://ses_frontend:user@db:5432/ses \
    pytest tests/test_api.py -v

Most tests use tokens made directly by the authentication module; the login tests and
the account tests go through the database.
"""

import os
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from frontend_api import authentication, query_builder
from frontend_api.authentication import Principal
from frontend_api.main import app
from frontend_api.query_executor import get_session

ADMIN_URL = os.environ.get(
    "SES_DB_URL", os.environ.get("DATABASE_URL", "postgresql://ses:ses@localhost:5432/ses")
)
T0 = "2098-06-01T12:00:00+00:00"
T1 = "2098-06-01T12:15:00+00:00"
START, END = "2098-06-01T00:00:00+00:00", "2098-06-02T00:00:00+00:00"
DAY = "2098-06-01"
PASSWORD = "a long test password"


def bearer(user: Principal) -> dict:
    return {"Authorization": f"Bearer {authentication.create_access_token(user)}"}


@pytest.fixture(scope="module")
def d():
    tag = uuid.uuid4().hex[:6]
    a, b = uuid.uuid4(), uuid.uuid4()
    data = {
        "tag": tag, "a": a, "b": b,
        "meter_a": f"TFA{tag}", "meter_b": f"TFB{tag}", "meter_free": f"TFU{tag}",
        "email_a": f"a-{tag}@example.org", "email_admin": f"admin-{tag}@example.org",
    }
    pw_hash = authentication.hash_password(PASSWORD)
    with psycopg.connect(ADMIN_URL, autocommit=True) as c:
        c.execute("INSERT INTO participants (id, name) VALUES (%s, %s), (%s, %s)",
                  [a, f"test-fapi-{tag}-a", b, f"test-fapi-{tag}-b"])
        c.execute("INSERT INTO meters VALUES (%s, %s), (%s, %s), (%s, NULL)",
                  [data["meter_a"], a, data["meter_b"], b, data["meter_free"]])
        # A feeds in, B consumes: shared 1.0 at T0 (all for B), 1.0 at T1 (half each)
        c.cursor().executemany("INSERT INTO readings VALUES (%s, %s, %s, %s)", [
            (data["meter_a"], T0, 2, 0), (data["meter_b"], T0, 0, 1),
            (data["meter_a"], T1, 1, 1), (data["meter_b"], T1, 0, 1),
        ])
        c.cursor().executemany("INSERT INTO community_simultaneity VALUES (%s, %s, %s, %s, 2)",
                      [(T0, 2, 1, 1), (T1, 1, 2, 1)])
        c.cursor().executemany(
            "INSERT INTO forecasts (participant_id, ts, run_date, from_grid_p50, model_version) "
            "VALUES (%s, %s, %s, %s, %s)",
            [(a, T0, "2098-05-30", 9, "old"), (a, T0, "2098-05-31", 1, "new"),
             (b, T0, "2098-05-31", 2, "new")],
        )
        c.cursor().executemany("INSERT INTO energy_prices VALUES (%s, %s)",
                               [(T0, 0.21), (T1, -0.01)])
        for pid in (a, b):
            key = "a" if pid == a else "b"
            data[f"appliance_{key}"] = c.execute(
                "INSERT INTO participant_appliances (participant_id, category, name, power_kw, "
                "earliest_start, latest_end, min_run_minutes) "
                "VALUES (%s, 'heat_pump', 'Warmtepomp', 3, '22:00', '07:00', 60) RETURNING id", [pid],
            ).fetchone()[0]
            data[f"advice_{key}"] = c.execute(
                "INSERT INTO advice (participant_id, advice_date, rank, appliance_category, "
                "appliance_id, suggested_start, suggested_end, impact, expected_shared_kwh) "
                "VALUES (%s, %s, 1, 'heat_pump', %s, %s, %s, 'high', 3.5) RETURNING id",
                [pid, DAY, data[f"appliance_{key}"], T0, T1],
            ).fetchone()[0]
        data["user_a"] = c.execute(
            "INSERT INTO users (email, password_hash, role, participant_id) "
            "VALUES (%s, %s, 'participant', %s) RETURNING id", [data["email_a"], pw_hash, a],
        ).fetchone()[0]
        data["user_admin"] = c.execute(
            "INSERT INTO users (email, password_hash, role) VALUES (%s, %s, 'administrator') "
            "RETURNING id", [data["email_admin"], pw_hash],
        ).fetchone()[0]

    data["participant"] = Principal(data["user_a"], "participant", a)
    data["admin"] = Principal(data["user_admin"], "administrator", None)
    data["viewer"] = Principal(uuid.uuid4(), "viewer", None)
    data["superadmin"] = Principal(uuid.uuid4(), "superadmin", None)
    with TestClient(app) as client:
        data["client"] = client
        yield data

    with psycopg.connect(ADMIN_URL, autocommit=True) as c:
        c.execute("DELETE FROM users WHERE email LIKE %s", [f"%-{tag}@example.org"])
        c.execute("DELETE FROM participants WHERE name LIKE %s", [f"test-fapi-{tag}%"])
        c.execute("DELETE FROM readings WHERE meter_reference LIKE %s", [f"TF_{tag}"])
        c.execute("DELETE FROM meters WHERE meter_reference LIKE %s", [f"TF_{tag}"])
        c.execute("DELETE FROM community_simultaneity WHERE ts >= %s AND ts < %s", [START, END])
        c.execute("DELETE FROM energy_prices WHERE ts >= %s AND ts < %s", [START, END])
        c.execute("DELETE FROM settings WHERE key = %s", [f"test_{tag}"])


# ---------- Authentication ----------


def test_health(d):
    assert d["client"].get("/health").json() == {"status": "ok"}


def test_login_refresh_logout(d):
    c = d["client"]
    assert c.post("/v1/auth/login", json={"email": d["email_a"], "password": "wrong"}
                  ).status_code == 401
    assert c.post("/v1/auth/login", json={"email": "nobody@example.org", "password": PASSWORD}
                  ).status_code == 401

    r = c.post("/v1/auth/login", json={"email": d["email_a"].upper(), "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["user"] == {"id": str(d["user_a"]), "email": d["email_a"], "role": "participant",
                            "participant_id": str(d["a"]), "must_change_password": False}
    cookie = r.headers["set-cookie"]
    assert "ses_refresh=" in cookie and "HttpOnly" in cookie and "Path=/v1/auth" in cookie

    me = c.get("/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.json()["role"] == "participant"

    r = c.post("/v1/auth/refresh")  # TestClient keeps the cookie
    assert r.status_code == 200 and r.json()["user"]["id"] == str(d["user_a"])

    assert c.post("/v1/auth/logout").status_code == 204
    assert c.post("/v1/auth/refresh").status_code == 401


def test_no_token_is_401(d):
    assert d["client"].get("/v1/simultaneity", params={"start": START, "end": END}
                           ).status_code == 401


# ---------- Permission matrix ----------


PERIOD = {"start": START, "end": END}
DAYS = {"start_date": DAY, "end_date": DAY}


@pytest.mark.parametrize("role, method, path, params, expected", [
    # everyone: prices and community simultaneity
    ("viewer", "GET", "/v1/prices", PERIOD, 200),
    ("viewer", "GET", "/v1/simultaneity", PERIOD, 200),
    # viewer: no participant data
    ("viewer", "GET", "/v1/readings", PERIOD, 403),
    ("viewer", "GET", "/v1/forecasts", PERIOD, 403),
    ("viewer", "GET", "/v1/advice", DAYS, 403),
    ("viewer", "GET", "/v1/appliances", None, 403),
    ("viewer", "GET", "/v1/participants", None, 403),
    # participant: no admin functions
    ("participant", "GET", "/v1/users", None, 403),
    ("participant", "GET", "/v1/settings", None, 403),
    ("participant", "GET", "/v1/uploads", None, 403),
    ("participant", "POST", "/v1/participants", None, 403),
    ("participant", "POST", "/v1/appliances", None, 403),
    # administrator: no feedback on someone else's advice
    ("admin", "PUT", f"/v1/advice/{uuid.uuid4()}/feedback", None, 403),
])
def test_permission_matrix(d, role, method, path, params, expected):
    r = d["client"].request(method, path, headers=bearer(d[role]), params=params,
                            json=None if method == "GET" else {})
    assert r.status_code == expected


# ---------- Energy data ----------


def test_participant_only_sees_own_readings(d):
    c, h = d["client"], bearer(d["participant"])
    rows = c.get("/v1/readings", headers=h, params={"start": START, "end": END}).json()
    assert {r["participant_id"] for r in rows} == {str(d["a"])}
    assert [r["shared_kwh"] for r in rows] == [0.0, 0.5]

    r = c.get("/v1/readings", headers=h,
              params={"start": START, "end": END, "participant_id": str(d["b"])})
    assert r.status_code == 403


def test_admin_sees_all_participants(d):
    c, h = d["client"], bearer(d["admin"])
    rows = c.get("/v1/readings", headers=h, params={"start": START, "end": END}).json()
    ours = [r for r in rows if r["participant_id"] in (str(d["a"]), str(d["b"]))]
    assert len(ours) == 4

    rows = c.get("/v1/readings", headers=h, params={
        "start": START, "end": END, "participant_id": str(d["b"]), "bucket": "hour"}).json()
    assert rows == [{"participant_id": str(d["b"]), "ts": "2098-06-01T12:00:00Z",
                     "to_grid_kwh": 0.0, "from_grid_kwh": 2.0, "shared_kwh": 1.5,
                     "quarter_count": 2}]


def test_row_level_security_is_second_check(d):
    """Even if the API forgot the participant filter, the database only returns own rows."""
    sessions = get_session(d["participant"])
    db = next(sessions)
    try:
        rows = query_builder.participant_readings(db, T0, END, "quarter", None)
        assert {r["participant_id"] for r in rows} == {d["a"]}
        assert {p["id"] for p in query_builder.list_participants(db)} == {d["a"]}
        meters = query_builder.list_meters(db, False)
        assert {m["meter_reference"] for m in meters} == {d["meter_a"]}
    finally:
        sessions.close()


def test_simultaneity_with_summary(d):
    r = d["client"].get("/v1/simultaneity", headers=bearer(d["viewer"]),
                        params={"start": START, "end": END, "bucket": "day"}).json()
    assert r["summary"] == {"total_to_grid_kwh": 3.0, "total_from_grid_kwh": 3.0,
                            "shared_kwh": 2.0, "simultaneity": 0.6667, "quarter_count": 2}
    # one Dutch day: starts at 22:00 UTC the evening before (summer time)
    assert [row["ts"] for row in r["rows"]] == ["2098-05-31T22:00:00Z"]


def test_forecasts_latest_run(d):
    rows = d["client"].get("/v1/forecasts", headers=bearer(d["participant"]),
                           params={"start": START, "end": END}).json()
    assert len(rows) == 1 and rows[0]["model_version"] == "new"
    assert rows[0]["from_grid_p50"] == 1.0


def test_prices(d):
    rows = d["client"].get("/v1/prices", headers=bearer(d["participant"]),
                           params={"start": START, "end": END}).json()
    assert [r["price_eur_per_kwh"] for r in rows] == [0.21, -0.01]


@pytest.mark.parametrize("params", [
    {"start": END, "end": START},
    {"start": START, "end": "2100-01-01T00:00:00+00:00"},
    {"start": "2098-06-01T00:00:00", "end": END},  # no time zone
])
def test_invalid_period_is_422(d, params):
    r = d["client"].get("/v1/prices", headers=bearer(d["admin"]), params=params)
    assert r.status_code == 422


# ---------- Advice ----------


def test_advice_and_feedback(d):
    c, h = d["client"], bearer(d["participant"])
    rows = c.get("/v1/advice", headers=h, params={"start_date": DAY, "end_date": DAY}).json()
    assert [r["id"] for r in rows] == [str(d["advice_a"])]
    assert rows[0]["appliance_id"] == str(d["appliance_a"]) and rows[0]["appliance_name"] == "Warmtepomp"

    r = c.put(f"/v1/advice/{d['advice_a']}/feedback", headers=h, json={"feedback": "accepted"})
    assert r.status_code == 200 and r.json()["feedback"] == "accepted"
    assert r.json()["appliance_name"] == "Warmtepomp"

    # someone else's advice does not exist for this participant
    r = c.put(f"/v1/advice/{d['advice_b']}/feedback", headers=h, json={"feedback": "rejected"})
    assert r.status_code == 404


# ---------- Appliances ----------


def test_participant_changes_own_comfort_limits(d):
    c, h = d["client"], bearer(d["participant"])
    r = c.patch(f"/v1/appliances/{d['appliance_a']}", headers=h,
                json={"earliest_start": "23:00:00", "min_run_minutes": 90})
    assert r.status_code == 200
    assert r.json()["earliest_start"] == "23:00:00" and r.json()["min_run_minutes"] == 90

    assert c.patch(f"/v1/appliances/{d['appliance_b']}", headers=h,
                   json={"min_run_minutes": 30}).status_code == 404
    assert c.patch(f"/v1/appliances/{d['appliance_a']}", headers=h,
                   json={"participant_id": str(d["b"])}).status_code == 422  # no such field
    assert c.patch(f"/v1/appliances/{d['appliance_a']}", headers=h,
                   json={"min_run_minutes": None}).status_code == 422
    # renaming is for administrators only
    assert c.patch(f"/v1/appliances/{d['appliance_a']}", headers=h,
                   json={"name": "Mijn warmtepomp"}).status_code == 403


def test_admin_manages_appliances(d):
    c, h = d["client"], bearer(d["admin"])
    body = {"participant_id": str(d["b"]), "category": "transport", "name": "Auto", "power_kw": "11",
            "earliest_start": "18:00", "latest_end": "07:00", "min_run_minutes": 120}
    r = c.post("/v1/appliances", headers=h, json=body)
    assert r.status_code == 201 and r.json()["name"] == "Auto"
    assert c.post("/v1/appliances", headers=h, json=body).status_code == 409  # same name
    # a second appliance of the same kind, with another name
    second = c.post("/v1/appliances", headers=h, json={**body, "name": " Tweede auto "})
    assert second.status_code == 201 and second.json()["name"] == "Tweede auto"
    # a custom appliance
    pool = c.post("/v1/appliances", headers=h, json={**body, "category": "other", "name": "Zwembadpomp",
                                                     "power_kw": "1.1"})
    assert pool.status_code == 201 and pool.json()["category"] == "other"
    assert c.post("/v1/appliances", headers=h, json={**body, "name": "  "}).status_code == 422
    # rename, but not to a name the participant already has
    renamed = c.patch(f"/v1/appliances/{second.json()['id']}", headers=h, json={"name": "Bestelbus"})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Bestelbus"
    assert c.patch(f"/v1/appliances/{second.json()['id']}", headers=h,
                   json={"name": "Auto"}).status_code == 409
    for appliance in (r, second, pool):
        assert c.delete(f"/v1/appliances/{appliance.json()['id']}", headers=h).status_code == 204


# ---------- Participants and meters ----------


def test_admin_links_meter(d):
    c, h = d["client"], bearer(d["admin"])
    unlinked = c.get("/v1/meters", headers=h, params={"unlinked": "true"}).json()
    assert d["meter_free"] in {m["meter_reference"] for m in unlinked}

    path = f"/v1/meters/{d['meter_free']}/participant"
    assert c.put(path, headers=bearer(d["participant"]),
                 json={"participant_id": str(d["a"])}).status_code == 403
    r = c.put(path, headers=h, json={"participant_id": str(d["b"])})
    assert r.status_code == 200 and r.json()["participant_id"] == str(d["b"])
    assert c.put(path, headers=h, json={"participant_id": str(uuid.uuid4())}).status_code == 422
    assert c.put("/v1/meters/NOPE/participant", headers=h,
                 json={"participant_id": None}).status_code == 404


def test_admin_manages_participants(d):
    c, h = d["client"], bearer(d["admin"])
    name = f"test-fapi-{d['tag']}-c"
    r = c.post("/v1/participants", headers=h, json={"name": name})
    assert r.status_code == 201 and r.json()["meter_references"] == []
    assert c.post("/v1/participants", headers=h, json={"name": name}).status_code == 409
    pid = r.json()["id"]
    r = c.patch(f"/v1/participants/{pid}", headers=h, json={"name": name + "x"})
    assert r.json()["name"] == name + "x"
    assert c.delete(f"/v1/participants/{pid}", headers=h).status_code == 204
    assert c.delete(f"/v1/participants/{pid}", headers=h).status_code == 404


# ---------- Settings and uploads ----------


def test_settings(d):
    c, h, key = d["client"], bearer(d["admin"]), f"test_{d['tag']}"
    r = c.put(f"/v1/settings/{key}", headers=h, json={"value": {"KV": 13.8}})
    assert r.status_code == 200 and r.json()["value"] == {"KV": 13.8}
    c.put(f"/v1/settings/{key}", headers=h, json={"value": [1, 2]})
    assert {"key": key, "value": [1, 2]}.items() <= next(
        s for s in c.get("/v1/settings", headers=h).json() if s["key"] == key).items()
    assert c.put("/v1/settings/Bad-Key", headers=h, json={"value": 1}).status_code == 422


def test_upload_list(d):
    r = d["client"].get("/v1/uploads", headers=bearer(d["admin"]))
    assert r.status_code == 200
    assert d["client"].get(f"/v1/uploads/{uuid.uuid4()}",
                           headers=bearer(d["admin"])).status_code == 404


# ---------- Accounts ----------


def test_admin_manages_participant_accounts(d):
    c, h = d["client"], bearer(d["admin"])
    email = f"b-{d['tag']}@example.org"
    body = {"email": email, "password": PASSWORD, "role": "participant",
            "participant_id": str(d["b"])}
    r = c.post("/v1/users", headers=h, json=body)
    assert r.status_code == 201
    user_id = r.json()["id"]
    assert c.post("/v1/users", headers=h, json=body).status_code == 409
    assert "password_hash" not in r.json()

    login = c.post("/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert login.json()["user"]["participant_id"] == str(d["b"])

    r = c.patch(f"/v1/users/{user_id}", headers=h, json={"password": "another long password"})
    assert r.status_code == 200
    assert c.post("/v1/auth/login", json={"email": email, "password": PASSWORD}).status_code == 401

    # a participant account needs a participant
    assert c.patch(f"/v1/users/{user_id}", headers=h,
                   json={"participant_id": None}).status_code == 422
    assert c.post("/v1/users", headers=h, json={**body, "password": "short"}).status_code == 422
    assert c.delete(f"/v1/users/{user_id}", headers=h).status_code == 204


def test_only_superadmin_manages_admin_accounts(d):
    c = d["client"]
    body = {"email": f"admin2-{d['tag']}@example.org", "password": PASSWORD,
            "role": "administrator"}
    assert c.post("/v1/users", headers=bearer(d["admin"]), json=body).status_code == 403
    # administrator may not promote a participant account either
    assert c.patch(f"/v1/users/{d['user_a']}", headers=bearer(d["admin"]),
                   json={"role": "administrator", "participant_id": None}).status_code == 403

    r = c.post("/v1/users", headers=bearer(d["superadmin"]), json=body)
    assert r.status_code == 201
    assert c.delete(f"/v1/users/{r.json()['id']}", headers=bearer(d["admin"])).status_code == 403
    assert c.delete(f"/v1/users/{r.json()['id']}",
                    headers=bearer(d["superadmin"])).status_code == 204


def test_cannot_delete_yourself(d):
    c, h = d["client"], bearer(d["admin"])
    assert c.delete(f"/v1/users/{d['user_admin']}", headers=h).status_code == 409


def test_viewer_and_superadmin_accounts(d):
    c = d["client"]
    viewer = {"email": f"viewer-{d['tag']}@example.org", "password": PASSWORD, "role": "viewer"}
    assert c.post("/v1/users", headers=bearer(d["admin"]), json=viewer).status_code == 201
    login = c.post("/v1/auth/login", json={"email": viewer["email"], "password": PASSWORD})
    assert login.json()["user"] == {**login.json()["user"], "role": "viewer",
                                    "participant_id": None}
    h = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert c.get("/v1/simultaneity", headers=h, params={"start": START, "end": END}
                 ).status_code == 200
    assert c.get("/v1/readings", headers=h, params={"start": START, "end": END}
                 ).status_code == 403

    superadmin = {"email": f"super-{d['tag']}@example.org", "password": PASSWORD,
                  "role": "superadmin"}
    assert c.post("/v1/users", headers=bearer(d["admin"]), json=superadmin).status_code == 403
    assert c.post("/v1/users", headers=bearer(d["superadmin"]), json=superadmin
                  ).status_code == 201
    login = c.post("/v1/auth/login", json={"email": superadmin["email"], "password": PASSWORD})
    assert login.json()["user"]["role"] == "superadmin"


def test_create_user_command(d, monkeypatch, capsys):
    from frontend_api.create_user import main

    email = f"cli-{d['tag']}@example.org"
    monkeypatch.setenv("SES_USER_PASSWORD", PASSWORD)
    assert main([email]) == 0
    assert "Created administrator account" in capsys.readouterr().out
    assert main([email]) == 2  # already exists
    login = d["client"].post("/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert login.status_code == 200 and login.json()["user"]["role"] == "administrator"
    assert login.json()["user"]["must_change_password"] is False  # the operator chose it

    monkeypatch.setenv("SES_USER_PASSWORD", "short")
    assert main([f"cli2-{d['tag']}@example.org"]) == 1


# ---------- Price indication ----------


def test_savings_for_participant_and_community(d):
    c = d["client"]
    period = {"start": START, "end": END}
    # tariffs 0.10 (Stolp) and 0.16 (surcharge), prices 0.21 at T0 and -0.01 at T1
    r = c.get("/v1/savings", headers=bearer(d["participant"]), params=period).json()
    assert r["tariffs"] == {"stolp_eur_per_kwh": 0.10, "dynamic_surcharge_eur_per_kwh": 0.16}
    # A uses 0.5 kWh shared at T1: dynamic 0.5 × 0.15, Stolp 0.5 × 0.10
    assert r["participant"]["shared_kwh"] == 0.5
    assert r["participant"]["saving_eur"] == pytest.approx(0.025, abs=0.006)
    # community: 1 kWh at T0 (0.37) and 1 kWh at T1 (0.15), Stolp 2 × 0.10
    assert r["community"] == {"shared_kwh": 2.0, "cost_dynamic_eur": 0.52,
                              "cost_stolp_eur": 0.2, "saving_eur": 0.32}

    assert c.get("/v1/savings", headers=bearer(d["participant"]),
                 params={**period, "participant_id": str(d["b"])}).status_code == 403
    assert c.get("/v1/savings", headers=bearer(d["viewer"]), params=period).json()["participant"] is None
    admin = c.get("/v1/savings", headers=bearer(d["admin"]),
                  params={**period, "participant_id": str(d["b"])}).json()
    assert admin["participant"]["shared_kwh"] == 1.5


def test_tariffs_come_from_settings(d):
    c, key = d["client"], "tariff_stolp_eur_per_kwh"
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        before = conn.execute("SELECT value FROM settings WHERE key = %s", [key]).fetchone()
    try:
        assert c.put(f"/v1/settings/{key}", headers=bearer(d["admin"]), json={"value": 0.05}).status_code == 200
        # a participant cannot read settings, but gets the tariff through tariff_settings()
        r = c.get("/v1/savings", headers=bearer(d["participant"]), params={"start": START, "end": END})
        assert r.json()["tariffs"]["stolp_eur_per_kwh"] == 0.05
        assert c.get("/v1/tariffs", headers=bearer(d["viewer"])).json() == {
            "stolp_eur_per_kwh": 0.05, "dynamic_surcharge_eur_per_kwh": 0.16}
        assert c.get("/v1/settings", headers=bearer(d["participant"])).status_code == 403
    finally:
        with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
            if before is None:
                conn.execute("DELETE FROM settings WHERE key = %s", [key])
            else:
                conn.execute("UPDATE settings SET value = %s WHERE key = %s",
                             [Jsonb(before[0]), key])


# ---------- Community forecast ----------


def test_community_forecast_only_shows_totals_of_three_or_more(d):
    c, period = d["client"], {"start": START, "end": END, "bucket": "quarter"}
    # only participants A and B have a forecast: too few to show a total
    assert c.get("/v1/forecasts/community", headers=bearer(d["participant"]), params=period).json() == []

    third = uuid.uuid4()
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute("INSERT INTO participants (id, name) VALUES (%s, %s)", [third, f"test-fapi-{d['tag']}-c3"])
        conn.execute(
            "INSERT INTO forecasts (participant_id, ts, run_date, to_grid_p50, from_grid_p50, model_version) "
            "VALUES (%s, %s, '2098-05-31', 4, 0.5, 'new')", [third, T0])
    # a participant sees the total, although they may not read the forecasts of others
    rows = c.get("/v1/forecasts/community", headers=bearer(d["participant"]), params=period).json()
    # latest runs at T0: A from 1 (not the old 9), B from 2, C to 4 and from 0.5
    assert rows == [{"ts": "2098-06-01T12:00:00Z", "to_grid_kwh": 4.0, "from_grid_kwh": 3.5,
                     "surplus_kwh": 0.5, "participant_count": 3}]
    assert c.get("/v1/forecasts", headers=bearer(d["participant"]),
                 params={"start": START, "end": END, "participant_id": str(third)}).status_code == 403
    # hour buckets sum the quarters
    hourly = c.get("/v1/forecasts/community", headers=bearer(d["viewer"]),
                   params={**period, "bucket": "hour"}).json()
    assert [r["ts"] for r in hourly] == ["2098-06-01T12:00:00Z"]


def test_latest_forecast_day(d):
    c = d["client"]
    # the fixture forecasts are on 1 June 2098 (12:00 UTC is still 1 June in Amsterdam)
    assert c.get("/v1/forecasts/latest-day", headers=bearer(d["admin"])).json()["day"] >= DAY
    assert c.get("/v1/forecasts/latest-day", headers=bearer(d["participant"])).json() == {"day": DAY}
    assert c.get("/v1/forecasts/latest-day", headers=bearer(d["viewer"])).status_code == 403


# ---------- Data quality ----------


def test_data_quality_finds_gaps_per_meter(d):
    c, meter = d["client"], f"TFQ{d['tag']}"
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute("INSERT INTO meters VALUES (%s, %s)", [meter, d["a"]])
        # 12:00, 12:15 and 13:00 present: 12:30 and 12:45 are missing
        conn.cursor().executemany("INSERT INTO readings VALUES (%s, %s, 0, 1)", [
            (meter, "2098-06-01T12:00:00+00:00"), (meter, "2098-06-01T12:15:00+00:00"),
            (meter, "2098-06-01T13:00:00+00:00")])
    rows = c.get("/v1/data-quality", headers=bearer(d["admin"]), params={"start": START, "end": END}).json()
    row = next(r for r in rows if r["meter_reference"] == meter)
    assert row["participant_name"] == f"test-fapi-{d['tag']}-a"
    assert (row["expected_quarters"], row["present_quarters"], row["missing_quarters"]) == (5, 3, 2)
    assert row["completeness"] == 0.6
    assert row["gaps"] == [{"start": "2098-06-01T12:30:00Z", "end": "2098-06-01T13:00:00Z", "quarters": 2}]
    # a meter with consecutive readings has no gaps
    assert next(r for r in rows if r["meter_reference"] == d["meter_a"])["gaps"] == []
    assert c.get("/v1/data-quality", headers=bearer(d["participant"]),
                 params={"start": START, "end": END}).status_code == 403


# ---------- Passwords ----------


def test_temporary_password_must_be_changed(d):
    c, admin = d["client"], bearer(d["admin"])
    email = f"temp-{d['tag']}@example.org"
    created = c.post("/v1/users", headers=admin, json={
        "email": email, "password": PASSWORD, "role": "participant", "participant_id": str(d["b"])})
    assert created.status_code == 201 and created.json()["must_change_password"] is True

    login = c.post("/v1/auth/login", json={"email": email, "password": PASSWORD}).json()
    assert login["user"]["must_change_password"] is True
    token = {"Authorization": f"Bearer {login['access_token']}"}

    # wrong current password, same password and too short are refused
    assert c.post("/v1/auth/password", headers=token, json={
        "current_password": "wrong password!", "new_password": "a new long password"}).status_code == 403
    assert c.post("/v1/auth/password", headers=token, json={
        "current_password": PASSWORD, "new_password": PASSWORD}).status_code == 422
    assert c.post("/v1/auth/password", headers=token, json={
        "current_password": PASSWORD, "new_password": "short"}).status_code == 422

    changed = c.post("/v1/auth/password", headers=token, json={
        "current_password": PASSWORD, "new_password": "a new long password"})
    assert changed.status_code == 200 and changed.json()["user"]["must_change_password"] is False
    assert c.post("/v1/auth/login", json={"email": email, "password": PASSWORD}).status_code == 401
    again = c.post("/v1/auth/login", json={"email": email, "password": "a new long password"}).json()
    assert again["user"]["must_change_password"] is False
    me = c.get("/v1/auth/me", headers={"Authorization": f"Bearer {again['access_token']}"}).json()
    assert me["email"] == email and me["must_change_password"] is False

    # a reset by the administrator is temporary again
    user_id = created.json()["id"]
    reset = c.patch(f"/v1/users/{user_id}", headers=admin, json={"password": "reset by the admin"})
    assert reset.json()["must_change_password"] is True
    c.delete(f"/v1/users/{user_id}", headers=admin)


def test_refresh_follows_a_changed_email(d):
    c, admin = d["client"], bearer(d["admin"])
    email = f"move-{d['tag']}@example.org"
    user_id = c.post("/v1/users", headers=admin, json={
        "email": email, "password": PASSWORD, "role": "viewer", "must_change_password": False}).json()["id"]
    assert c.post("/v1/auth/login", json={"email": email, "password": PASSWORD}).status_code == 200
    c.patch(f"/v1/users/{user_id}", headers=admin, json={"email": f"moved-{d['tag']}@example.org"})
    refreshed = c.post("/v1/auth/refresh")
    assert refreshed.status_code == 200 and refreshed.json()["user"]["email"] == f"moved-{d['tag']}@example.org"
    c.post("/v1/auth/logout")
    c.delete(f"/v1/users/{user_id}", headers=admin)


def test_too_many_failed_logins_are_refused(d):
    c = d["client"]
    for _ in range(5):
        assert c.post("/v1/auth/login", json={"email": d["email_a"], "password": "wrong"}).status_code == 401
    # also the right password is refused for a while
    assert c.post("/v1/auth/login", json={"email": d["email_a"], "password": PASSWORD}).status_code == 429
    # other addresses are not affected
    assert c.post("/v1/auth/login", json={"email": d["email_admin"], "password": PASSWORD}).status_code == 200
