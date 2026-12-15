# SES Frontend API

Single entry point for the web app (container **Frontend API**, C4 view 3.2). Built with FastAPI and psycopg, in the same way as the Backend API.

- logs users in and issues JWTs;
- checks the role and whether the user may see the requested data;
- answers queries directly from the database with login role `ses_frontend`;
- forwards CSV uploads to the Data processing service (`POST /imports`, with service token `SES_TOKEN_FRONTEND`).

## How it works

```
web app ──Bearer JWT──▶ Frontend API ──ses_frontend──▶ PostgreSQL
                          │                               │
              1. JWT → user, role, participant   3. SET LOCAL ROLE web_participant | web_admin
              2. may this role use the endpoint,    SET LOCAL app.participant_id = <own id>
                 and only for its own data?      4. GRANTs and row-level security check again
```

Every request is checked twice:

1. **In the API:** the access token gives the user, the role and (for a participant) the participant id. Each endpoint lists the roles that may use it (`403` otherwise), and `participant_scope` limits a participant to their own data.
2. **In the database:** the API switches to `web_participant` (participant, viewer) or `web_admin` (administrator, superadmin) and sets `app.participant_id`. Row-level security only returns a participant's own rows; a viewer has no participant id and only sees community data. If the API lets something through by mistake, the database still refuses it (also `403`) or returns nothing (`404`).

Every request is one transaction that commits before the response is sent (`Depends(get_session, scope="function")`).

### Components

| Module | C4 component |
| --- | --- |
| `endpoints/` | API endpoints: one router per resource, Pydantic validation |
| `authentication.py` | Authentication: Argon2 password check, JWTs, roles, data ownership |
| `query_builder.py` | Query builder: all SQL, parameterised, limited to the caller's data |
| `query_executor.py` | Query executor: connection pool, transaction, role switch per request |
| `upload_handler.py` | Upload handler: checks the CSV and forwards it to the processing service |

## Authentication

| Token | Lifetime | Where |
| --- | --- | --- |
| Access token (JWT, HS256) | 15 minutes (`ACCESS_TOKEN_MINUTES`) | In the web app's memory, sent as `Authorization: Bearer <token>` |
| Refresh token (JWT, HS256) | 7 days (`REFRESH_TOKEN_HOURS`) | HttpOnly cookie `ses_refresh`, `SameSite=Strict`, path `/v1/auth` |

Logging in calls the database function `auth_user_by_email` (no role can read `password_hash`) and checks the Argon2 hash in the API. After 5 failed logins for one address (`MAX_LOGIN_FAILURES`) further attempts get `429` for 15 minutes (`LOGIN_LOCK_MINUTES`, kept in memory per API process). A refresh loads the account again by id, so a changed role, e-mail address or a deleted account takes effect within one access token lifetime. Logout removes the cookie; an access token stays valid until it expires.

Passwords: an account created or reset by an administrator gets a temporary password (`must_change_password`); the login response says so and the web app asks for a new one first. Every user changes their own password with `POST /auth/password` (current and new password), through the database functions `auth_user_by_id` and `set_own_password` (migration `0006`), so no role needs `UPDATE` on `password_hash`.

## Endpoints

All endpoints are under `/v1`. Interactive documentation: `/docs`. P = participant, V = viewer, A = administrator, S = superadmin.

| Method | Path | P | V | A | S | Purpose |
|---|---|:-:|:-:|:-:|:-:|---|
| POST | `/auth/login` | – | – | – | – | Email and password → access token and refresh cookie |
| POST | `/auth/refresh` | – | – | – | – | New access token from the refresh cookie |
| POST | `/auth/logout` | – | – | – | – | Removes the refresh cookie |
| GET | `/auth/me` | ✓ | ✓ | ✓ | ✓ | The logged in user (e-mail, role, participant, whether the password must change) |
| POST | `/auth/password` | ✓ | ✓ | ✓ | ✓ | Change your own password (current and new) |
| GET | `/simultaneity?start&end&bucket` | ✓ | ✓ | ✓ | ✓ | Community simultaneity with totals for the period |
| GET | `/prices?start&end` | ✓ | ✓ | ✓ | ✓ | Dynamic day-ahead prices |
| GET | `/forecasts/latest-day` | own | | ✓ | ✓ | Local day of the most recent forecast ("the coming forecast") |
| GET | `/forecasts/community?start&end&bucket` | ✓ | ✓ | ✓ | ✓ | Expected feed-in, consumption and solar surplus of the whole community: the sum of all participants' latest P50, only for quarters with at least 3 participants (database function `community_forecast()`, migration `0005`) |
| GET | `/tariffs` | ✓ | ✓ | ✓ | ✓ | Tariffs of the price indication (settings or defaults) |
| GET | `/savings?start&end&participant_id` | own | community | ✓ | ✓ | Price indication: what shared energy saves compared with a normal dynamic contract, for a participant and for the community |
| GET | `/readings?start&end&bucket&participant_id` | own | | ✓ | ✓ | Consumption, feed-in and share of shared energy per participant |
| GET | `/forecasts?start&end&participant_id` | own | | ✓ | ✓ | Latest P10/P50/P90 forecast per quarter hour |
| GET | `/advice?start_date&end_date&participant_id` | own | | ✓ | ✓ | Top 3 advice with feedback and measured effect |
| PUT | `/advice/{id}/feedback` | own | | | | Accept or reject advice |
| GET | `/appliances?participant_id` | own | | ✓ | ✓ | Appliances and comfort limits |
| PATCH | `/appliances/{id}` | own | | ✓ | ✓ | Change comfort limits; renaming only by an administrator |
| POST, DELETE | `/appliances`, `/appliances/{id}` | | | ✓ | ✓ | Add or remove an appliance |
| GET | `/participants` | own | | ✓ | ✓ | Participants with their meters |
| POST, PATCH, DELETE | `/participants`, `/participants/{id}` | | | ✓ | ✓ | Manage participants |
| GET | `/meters?unlinked` | own | | ✓ | ✓ | Meters with participant and last reading |
| PUT | `/meters/{meter_reference}/participant` | | | ✓ | ✓ | Link a meter to a participant (or unlink with `null`) |
| POST | `/uploads?validate_only` | | | ✓ | ✓ | Upload a CSV export (multipart, field `file`) |
| GET | `/uploads`, `/uploads/{id}` | | | ✓ | ✓ | Imports with status and result (`import_log`) |
| GET | `/data-quality?start&end` | | | ✓ | ✓ | Per meter: completeness between its first and last reading, and the gaps (missing quarters merged into periods) |
| GET | `/settings` | | | ✓ | ✓ | System settings |
| PUT | `/settings/{key}` | | | ✓ | ✓ | Create or replace a setting (any JSON value) |
| GET | `/users` | | | ✓ | ✓ | Accounts (never the password hash) |
| POST, PATCH, DELETE | `/users`, `/users/{id}` | | | ✓ ¹ | ✓ | Manage accounts |
| GET | `/health` | – | – | – | – | Check for Docker, without a token |

1. An administrator manages participant and viewer accounts; administrator and superadmin accounts only by a superadmin. Nobody can delete their own account or change their own role.

Rules for data requests:

- All times need a time zone (`2026-06-01T00:00:00+02:00`), otherwise `422`. Periods are `[start, end)` and at most 366 days (`MAX_PERIOD_DAYS`).
- `bucket` is `quarter` (default), `hour`, `day` or `month`. Days and months follow Dutch local time, so a day starts at 22:00 or 23:00 UTC.
- `quarter_count` tells how many quarters with data are in a bucket; fewer than expected means gaps (missing quarters are never zero).
- `shared_kwh` in `/readings` is the participant's share: participant from_grid / total from_grid × community shared_kwh per quarter, summed per bucket.
- A participant who asks for another `participant_id` gets `403`; advice or appliances of someone else give `404`.

Appliances: every appliance has a kind (`category`, used for the advice text; `other` for a custom appliance) and a `name`. A participant may have several appliances of one kind; the name must be unique per participant (`409` otherwise). Advice carries `appliance_id` and `appliance_name`, so it says which appliance it is about (both empty when that appliance was deleted).

Price indication (`/savings`): per quarter with a known day-ahead price, shared energy would cost `price + surcharge` with a normal dynamic contract and costs the Stolp tariff with the Energie Stolp contract; `saving = dynamic - stolp`. For a participant the shared energy is their share per quarter (as in `/readings`). The tariffs are the settings `tariff_stolp_eur_per_kwh` (default 0.10) and `tariff_dynamic_surcharge_eur_per_kwh` (default 0.16, energy tax, VAT and supplier margin). Participants read them through the database function `tariff_settings()` (migration `0003`), because they may not read the settings table. Quarters without a price are left out and counted in `quarters_without_price`.

Uploads: the file must end in `.csv`, be non-empty and at most 200 MB (`MAX_UPLOAD_BYTES`). The answer of the processing service is passed on: `202` with `import_id` (follow it with `GET /uploads/{import_id}`), `200` with the report for `validate_only=true`, `409` for a file that was imported before. If the processing service cannot be reached: `503` (`504` on a timeout, `502` on an error). Put a body size limit on the reverse proxy as well; the API only checks the size after receiving the file.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `FRONTEND_DATABASE_URL` | `postgresql://ses_frontend:user@db:5432/ses` | Database, login role `ses_frontend` |
| `SES_JWT_SECRET` | – (required, ≥ 32 characters) | Signs the JWTs |
| `ACCESS_TOKEN_MINUTES` | `15` | Lifetime of the access token |
| `REFRESH_TOKEN_HOURS` | `168` | Lifetime of the refresh token |
| `REFRESH_COOKIE_SECURE` | `true` | `false` only for local http |
| `CORS_ORIGINS` | empty | Web app origins (comma separated), e.g. `http://localhost:5173` |
| `PROCESSING_SERVICE_URL` | `http://data-processing-service:8000` | Data processing service |
| `SES_TOKEN_FRONTEND` | – (required) | Service token sent to the data processing service |
| `PROCESSING_TIMEOUT` | `300` | Seconds per upload request |
| `MAX_UPLOAD_BYTES` | `209715200` | Largest CSV upload |
| `MAX_PERIOD_DAYS` | `366` | Longest period per data request |
| `SES_TIMEZONE` | `Europe/Amsterdam` | Time zone for day and month buckets |

Generate a secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

## Running

```bash
cd services/frontend-api
SES_JWT_SECRET=dev-secret-of-at-least-thirty-two-chars SES_TOKEN_FRONTEND=dev-frontend \
FRONTEND_DATABASE_URL=postgresql://ses_frontend:user@db:5432/ses \
uvicorn frontend_api.main:app --host 0.0.0.0 --port 8002 --reload
```

Then open `http://localhost:8002/docs`. Create the first account from the command line:

```bash
python -m frontend_api.create_user admin@example.org                     # administrator, asks for a password
SES_USER_PASSWORD='...' python -m frontend_api.create_user p01@example.org --role participant --participant-id <uuid>
```

The command uses `FRONTEND_DATABASE_URL` and acts as `web_admin`; exit code `2` means the account already exists.

## Testing

The unit tests (`test_authentication.py`, `test_uploads.py`) need no database. `test_api.py` runs against the real database with migration `0001`, creates its own data and removes it afterwards.

```bash
cd services/frontend-api
pytest -v
```

## Known limitations

- The detailed import report (issues per line) only exists in the processing service; `GET /uploads/{id}` shows status and counts from `import_log`.
- No rate limiting on `/auth/login` yet.
