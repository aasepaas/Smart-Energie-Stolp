# Forecast pipeline

Container **Forecast pipeline** (Python, LightGBM, MLflow client). Elke avond om 20:00 voorspelt
hij voor morgen de teruglevering en de afname van elke deelnemer, per kwartier, met P10, P50 en
P90. Hij gebruikt daarvoor het `production`-model uit de model registry en de weersverwachting.
De prijzen, de optimizer en de adviezen volgen later.

## Componenten (C4 3.5)

| Module | Component | Wat het doet |
| --- | --- | --- |
| `scheduler.py` | Run scheduler | Start elke avond om `RUN_TIME` een run en voert de stappen hieronder op volgorde uit. |
| `model_loader.py` | Model loader | Laadt de versie met het alias `production` uit MLflow, bij elke run opnieuw. |
| `weather_client.py` | Weather client | Weersverwachting per kwartier van Open-Meteo, met dezelfde variabelen en tijdsindeling als bij het trainen (`ses_common.weather`). |
| `forecaster.py` | Forecaster | P10/P50/P90 per meter en kwartier, opgeteld per deelnemer en voor de gemeenschap. |
| `ses_common.backend_client` | Backend client | Leest meters en deelnemers, en schrijft de voorspellingen (`packages/ses-common`). |

Nog niet gebouwd:

- `price_client`: haalt de day-ahead-prijzen op;
- `optimizer`: plant de apparaten in;
- `ranker`: kiest de top 3 adviezen.

## Een run

1. **Model**: de versie van `ses-forecast` met het alias `production`. Er wordt altijd de nieuwste
   gepromoveerde versie gebruikt, want de training pipeline verplaatst dat alias. De run stopt in
   twee gevallen:
   - er is nog geen `production`-versie: draai eerst een training;
   - het model is getraind met andere kenmerken dan `ses-common` nu maakt (`ModelMismatch`).
2. **Meters**: `GET /v1/meters` geeft per meter de deelnemer. Er wordt voorspeld voor alle meters
   die het model kent. Een nieuwe meter, die nog niet in het model zit, krijgt pas een voorspelling
   na de volgende training.
3. **Weer**: de weersverwachting voor alle kwartieren van morgen in Nederlandse tijd. Dat zijn er
   96, of 92 en 100 als de klok wordt verzet. Zonder weer stopt de run.
4. **Voorspelling**: P10, P50 en P90 voor teruglevering en afname, per meter en kwartier. Daarna
   worden de meters van elke deelnemer opgeteld.
5. **Opslaan**: `POST /v1/forecasts`, per deelnemer en kwartier, met:
   - `run_date`: de avond van de run;
   - `model_version`: bijvoorbeeld `ses-forecast/1`.

   Bestaat er al een voorspelling voor dezelfde deelnemer, hetzelfde kwartier en dezelfde avond,
   dan blijft die staan: de eerste run van de avond telt.

**Meters zonder deelnemer** worden wel voorspeld en tellen mee in de samenvatting voor de
gemeenschap, maar worden niet opgeslagen, want de database bewaart voorspellingen per deelnemer.
Koppel meters aan deelnemers met `PUT /v1/meters/{meter_reference}/participant` in de Frontend API.

**Over het optellen**: de som van de P50's is een goede schatting van het totaal. De som van de
P10's is lager dan de echte P10 van het totaal, en de som van de P90's hoger, omdat niet alle meters
tegelijk meevallen of tegenvallen. Voor een deelnemer met één meter maakt dat niets uit.

## Draaien

De service start automatisch met de dev-container (`forecast-pipeline` in
`.devcontainer/compose.yaml`) en wacht dan tot `RUN_TIME`. Hij heeft geen poort en geen
`--reload`: start de container opnieuw na een wijziging in de code.

```bash
# in de dev-container (de omgevingsvariabelen staan al klaar)
python -m forecast_pipeline --dry-run                       # morgen voorspellen, niets opslaan
python -m forecast_pipeline --dry-run --csv voorspelling.csv  # ook per meter in een CSV, met Nederlandse tijd
python -m forecast_pipeline                                 # morgen voorspellen en opslaan
python -m forecast_pipeline --day 2026-12-10                # een andere dag

# vanaf de host (macOS of WSL)
docker compose -p ses-dev exec forecast-pipeline python -m forecast_pipeline --dry-run
docker compose -p ses-dev logs -f forecast-pipeline         # het avondschema volgen
docker compose -p ses-dev restart forecast-pipeline         # na een wijziging in de code
```

Na een `git pull` met deze service: kies **Rebuild and Reopen in Container**. Dan wordt de nieuwe
container gebouwd en installeert `post-create.sh` het pakket ook in de werkcontainer.

Een run eindigt met een samenvatting in JSON:

| Veld | Betekenis |
| --- | --- |
| `day`, `run_date` | De voorspelde dag en de avond van de run. |
| `model_version` | Gebruikte versie, bijvoorbeeld `ses-forecast/1`. |
| `quarters`, `meters_forecast` | Aantal kwartieren (96, 92 of 100) en aantal voorspelde meters. |
| `participants`, `rows_written`, `stored` | Deelnemers met een voorspelling, rijen die nieuw zijn opgeslagen, en of er is opgeslagen (`false` bij `--dry-run`). |
| `unlinked_meters` | Meters zonder deelnemer: voorspeld, maar niet opgeslagen. |
| `meters_not_in_model` | Nieuwe meters: nog geen voorspelling tot de volgende training. |
| `community` | De hele gemeenschap: teruglevering en afname (P50) in kWh, het aantal kwartieren met overschot, en het tijdvak van 2 uur met het grootste verwachte overschot (`best_window`). |

Wat je in de log ziet:

| Log | Stap |
| --- | --- |
| `Next forecast run at 2026-12-09T20:00:00+01:00` | Het schema wacht tot de volgende avond. |
| `Loaded ses-forecast/1 (alias production, 42 meters, trained on data until ...)` | 1. Het model is geladen. |
| `... meters are not linked to a participant; their forecast is not stored: ...` | 2. Koppel deze meters aan een deelnemer. |
| `Weather forecast for 96 quarters at 52.08, 4.55 (temperature_2m, shortwave_radiation)` | 3. Het weer is opgehaald. |
| `Forecast 2026-12-10 with ses-forecast/1: feed-in ... kWh, consumption ... kWh, ...` | 4–5. De voorspelling, en hoeveel rijen er zijn opgeslagen. |

## Instellingen

| Variabele | Standaard | Betekenis |
| --- | --- | --- |
| `BACKEND_API_URL` | – (verplicht) | Backend API, bijvoorbeeld `http://backend-api:8001/v1` |
| `SES_TOKEN_FORECAST` | – (verplicht) | Token van deze service voor de Backend API |
| `MLFLOW_TRACKING_URI` | `http://mlflow:5000` | Model registry |
| `MLFLOW_MODEL_NAME` | `ses-forecast` | Geregistreerd model |
| `MLFLOW_PRODUCTION_ALIAS` | `production` | Alias van de versie die wordt gebruikt |
| `RUN_TIME` | `20:00` | Tijd van de avondrun, in Nederlandse tijd (Europe/Amsterdam) |
| `HEARTBEAT_FILE` | `/tmp/forecast-pipeline.alive` | Bestand dat de healthcheck controleert |
| `BACKEND_TIMEOUT` | `120` | Seconden per verzoek aan de Backend API |

Weerlocatie en Open-Meteo-adressen: zie `packages/ses-common/README.md`.

**Healthcheck**: er is geen HTTP-server. Daarom raakt het schema het bestand `HEARTBEAT_FILE`
minstens elke 5 minuten aan, en vindt Docker de container ongezond als het bestand ouder is dan
10 minuten.

## Tests

```bash
cd services/forecast-pipeline && pytest -v
```

De tests gebruiken een nep-Backend API, nepweer en een lokale MLflow met SQLite. Het model in de
tests wordt geregistreerd en gepromoveerd zoals de training pipeline dat doet. De tests hebben dus
geen internet, database of draaiende service nodig.

Ze dekken deze gevallen:

- opslaan per deelnemer: twee meters van één deelnemer worden opgeteld;
- de hele Nederlandse dag, en de dag met 100 kwartieren;
- meters zonder deelnemer en nieuwe meters;
- `--dry-run`;
- een nieuw gepromoveerde versie;
- geen `production`-model;
- geen weer;
- de samenvatting van het overschot;
- de command line;
- het avondschema: de volgende runtijd, de zomertijd, en dat een mislukte run het schema niet stopt.

## Problemen oplossen

| Melding | Oplossing |
| --- | --- |
| `No version of ses-forecast has the alias production yet` | Draai eerst een training (`services/training-pipeline`). |
| `The model was trained with other features than ses-common builds now` | Het model past niet bij deze versie van `ses-common`: draai een nieuwe training. |
| `Weather is missing ...` of `Request to ... failed` | Open-Meteo is niet bereikbaar. Zonder weer is er geen voorspelling; probeer het later opnieuw. |
| `rows_written: 0` en `participants: 0` | Geen enkele meter is gekoppeld aan een deelnemer (zie `unlinked_meters`). |
| `rows_written: 0` en `participants` > 0 | `--dry-run`, of de voorspelling voor deze avond bestond al (de eerste run telt). |
| `401` | Verkeerd token: controleer `SES_TOKEN_FORECAST`. |

## Bekende beperkingen

- **Nog geen prijzen, planning en adviezen.** De price client, de optimizer en de ranker moeten
  nog gebouwd worden.
- **Alleen per deelnemer opgeslagen.** Meters zonder deelnemer worden niet opgeslagen.
- **Een tweede run op dezelfde avond verandert niets,** ook niet met een nieuwer model.
- **Eén weerpunt.** De weersverwachting is één punt (Benthuizen) voor alle deelnemers.
