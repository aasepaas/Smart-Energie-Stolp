# Web app

Container **Web app** (C4 view 3.1): single-page application in React and TypeScript. It only talks to the Frontend API; all data is read and written through it.

## Current state: demo with two areas

The administrator area and the participant area are separate, each with its own tabs.

**Login (`/login`)**: one login screen for both roles (demo: no check yet, Enter logs in). The demo administrator address (`VITE_DEMO_EMAIL`, e.g. `admin@example.org`) or an address like `beheerder@...` opens the admin area; `p02@example.org` opens participant P02. Each area sends you back to the login screen without its own login.

**Administrator (`/beheer`)**:

| Route | Tab | Frontend API |
| --- | --- | --- |
| `/beheer/stolp` | **Energiestolp**: simultaneity over a period, forecast of the whole Stolp for the coming day or another day | `/simultaneity`, `/savings`, `/forecasts/latest-day`, `/forecasts/community` |
| `/beheer/imports` | **Imports**: import the CSV export (the administrator collects it from the grid operator); the imported files with date, period, rows and new meters, and the reason when an import failed; where data is missing per meter (between its first and last reading), with one conclusion on top | `/uploads`, `/data-quality` |
| `/beheer/deelnemers/:id?` | **Deelnemers**: one table with all participants; a participant opens with their consumption history, meters and appliances | `/participants`, `/appliances`, `/meters`, `/readings`, `/advice` |
| `/beheer/instellingen` | **Instellingen**: the energy price parameters of the price indication (Stolp tariff and surcharge of a dynamic contract) | `/tariffs`, `PUT /settings/{key}` |

**Participant (`/deelnemer`)**: three tabs. A demo bar chooses which day counts as today (after the 16:00 forecast run).

| Route | Tab | Frontend API |
| --- | --- | --- |
| `/deelnemer/morgen` | **Morgen**: advice for tomorrow, each with "Ja, ik doe dit" / "Nee, liever niet" (stored as feedback; needs a real participant login), and one chart with bars for the solar energy expected to be left over in the Stolp and a line for the participant's predicted consumption, each scaled to its own busiest hour, with the advice windows shaded | `/advice`, `PUT /advice/{id}/feedback`, `/forecasts`, `/forecasts/community`, `/prices`, `/tariffs` |
| `/deelnemer/verbruik` | **Mijn verbruik**: own consumption in one day (per quarter hour, as measured), week (per day, Monday to Sunday), month (per day) or year (per month); choose which one with the arrows or any date in it; split into solar energy from the neighbours and the rest | `/readings` |
| `/deelnemer/besparing` | **Besparing**: what the Stolp contract saved up to today compared with a normal dynamic contract, and what the whole Stolp saved | `/savings`, `/advice`, `/simultaneity` |

The admin view of a participant has a link that opens their participant screen (`/deelnemer/morgen?als=<id>`).

Notes:

- Real login for every role (`POST /v1/auth/login`): the access token stays in memory, the refresh token in an HttpOnly cookie; after a reload the session is restored with that cookie. Routes are guarded per role (`src/auth/`); the Frontend API and the database check again. A temporary password (new account or reset) must be changed first (`/wachtwoord`). the login only remembers (in this browser tab) that the administrator logged in and which participant is shown. The real login (`POST /v1/auth/login`, participant token, route guards) comes later. Never use the demo account outside local development: the password ends up in the JavaScript bundle.
- The headline simultaneity is the API's total (sum of shared energy / sum of feed-in), never an average of daily percentages.
- The participant screen avoids technical terms and only shows what is known at 16:00 (`FORECAST_TIME` in `src/features/participant-view/summary.ts`). Giving feedback on advice needs the participant's own token, so it is not possible yet.
- Light and dark mode: every top bar has a switch. Without a choice the page follows the system setting; a choice is stored in this browser (`src/app/theme.ts`).
- The style is deliberately plain: sections separated by rules, square corners, compact tables, one brand color (dark green).

## Structure

| Folder | C4 component | Content |
| --- | --- | --- |
| `src/app/` | User interface | `App.tsx` (router), `AdminLayout.tsx` and `ParticipantLayout.tsx` (two areas with their own tabs), `session.ts`, `pages/admin/` and `pages/participant/`, `app.css` (design tokens, light and dark) |
| `src/api/` | API client | `client.ts` (fetch wrapper, silent demo login, one function per endpoint), `types.ts` |
| `src/features/data-import/` | Data import | `UploadPanel.tsx`, `ImportHistory.tsx` |
| `src/features/data-view/` | Data view | simultaneity dashboard and chart (Recharts) |
| `src/features/participant-view/` | Data view (participant) | `AdviceSection.tsx`, `HourBars.tsx` (hourly charts with advice windows), `UsageHistory.tsx`, `SavingsSection.tsx`, `summary.ts` and `history.ts` (plain-language calculations) |
| `src/features/participants/` | (new: participant management) | `ParticipantTable.tsx`, `ParticipantDetail.tsx`, `ApplianceEditor.tsx` |
| `src/features/settings/` | Settings | `TariffSettings.tsx` (energy price parameters) |
| `src/app/pages/LoginPage.tsx` | Authentication | one login form for participants and the administrator (demo: no check yet); later the real login, refresh token and route guards |

All Dutch UI text is in `src/texts.ts`; code stays in English. Formatting and period helpers (Dutch local days ↔ UTC) are in `src/format.ts`.

## Running the demo (dev container)

The Frontend API, Backend API, Data processing service and database start with the dev container.

1. Create the first administrator once (or a superadmin with `--role superadmin`):
   ```bash
   cd services/frontend-api
   python -m frontend_api.create_user admin@example.org      # asks for a password (at least 12 characters)
   ```
2. Start the web app, open `http://localhost:5173` and log in with that account:
   ```bash
   cd web-app
   npm install                     # only the first time
   npm run dev
   ```
3. On **Imports**, upload `database/seed/meter_data_4_weeks.csv`. Expected: 52,328 rows, 21 new meters, simultaneity 31.2 % over 16 March to 12 April 2026.
4. Fill the participant pages with demo data (participants, appliances, forecasts, advice; see `database/seed/README.md`):
   ```bash
   SES_USER_PASSWORD='<admin password>' python database/seed/seed_demo.py admin@example.org
   ```
5. **Deelnemers** now lists 20 participants, and **Accounts** their accounts `p01@example.org` … `p20@example.org` (password: the admin password). Log in as one of them to see the participant screen.

Vite forwards `/v1` to `http://frontend-api:8002`. Outside the dev container: `FRONTEND_API_URL=http://localhost:8002 npm run dev`.

## Commands

```bash
npm run dev       # development server with hot reload
npm test          # unit tests (Vitest)
npm run build     # type check and production build in dist/
```

## Later

A `Dockerfile` (static build behind nginx), the login form with refresh token, route guards per role (the participant view only for the own participant, with feedback buttons), and splitting the bundle (Recharts makes it larger than 500 kB).
