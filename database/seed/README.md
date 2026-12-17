# Seed

Invented data for development, tests and the demo, in the same format as the real export. Never put real meter data here.

| File | Content |
| --- | --- |
| `meter_data_4_weeks.csv` | Meter data export: 20 participants, 21 meters, 16 March to 13 April 2026 (local time, includes the switch to summer time), 52,328 rows |
| `participants.csv` | Link table participant -> meter with validity period and profile (solar panels, EV, heat pump) |
| `test_seed_data.py` | Checks that the files import without errors and behave like a community |
| `seed_demo.py` | Demo data for the web app: participants, meter links, appliances, accounts, forecasts, advice, feedback and measured effect, all written through the APIs |
| `test_seed_demo.py` | Unit tests of the calculations in `seed_demo.py` |

## The community

19 households (small consumer connections `KV`) and a sports club (large consumer connection `GV01`). 10 households and the sports club have solar panels (south, east or west), 5 households have an EV, and 6 households and the sports club have a heat pump. The weather is the same for everyone: clear, mixed or overcast days.

Feed-in and consumption are calculated in steps of 5 minutes and summed per quarter hour, so both can be > 0 in the same quarter. Over the 4 weeks the simultaneity is about 31%; calculated per day it would wrongly look like almost 100%.

Built-in situations for the import:

- **Meter switch:** P07 gets a new meter on 1 April (`KV07` ends, `KV21` starts).
- **Participant joins later:** P18 (`KV18`) starts on 30 March.
- **Outage:** `KV04` misses 3 hours on 8 April (12 quarters, a gap).

## Usage

```bash
python -m pytest database/seed                                       # check the seed data

cd services/data-processing-service
python -m data_processing_service ../../database/seed/meter_data_4_weeks.csv   # import into the dev database
```

## Demo data for the web app

The forecast and training pipelines do not exist yet, so `seed_demo.py` plays their part (and that of the administrator and the participants). It writes nothing directly into the database:

| Acts as | Through | Writes |
| --- | --- | --- |
| administrator | Frontend API | the 20 participants of `participants.csv` with their meters, flexible appliances and a participant account each (`p01@example.org` ...); the tariffs for the price indication |
| forecast pipeline | Backend API | invented day-ahead prices per quarter (cheap around noon on sunny days), P10/P50/P90 forecasts per quarter (around the actual readings) and the top 3 advice per day: the window in the comfort limits with the most community surplus |
| participant | Frontend API | feedback on the advice (accepted, rejected or none), except on the last day |
| training pipeline | Backend API | the measured effect of each advice |

Run it in the dev container after importing `meter_data_4_weeks.csv` and creating the admin account (`python -m frontend_api.create_user`):

```bash
SES_USER_PASSWORD='<admin password>' python database/seed/seed_demo.py admin@example.org
```

Appliances: every household gets a washing machine; even-numbered households a dishwasher; families a tumble dryer; the flags in `participants.csv` add an EV and a heat pump; P09 (large roof) also has a custom appliance, a pool pump (kind `other`); the sports club has two heat pumps (kantine and kleedkamers, several of one kind) and an electric boiler. Every advice is linked to the appliance it is about.

The participant accounts get the same password. Running it again gives the same result. The numbers are invented: they only make the pages look like they will with real pipelines.
