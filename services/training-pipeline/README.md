# Ingest and training pipeline

Container **Ingest and training pipeline** (Python, LightGBM, MLflow client). Na elke import meet
hij het effect van adviezen, traint hij het voorspelmodel en registreert hij het in de model
registry. Een nieuwe versie wordt alleen `production` als hij minstens zo goed is als de huidige
`production`-versie.

## Componenten (C4 3.4)

| Module | Component | Wat het doet |
| --- | --- | --- |
| `training_orchestrator.py` | Training orchestrator | FastAPI-app met `POST /training-runs`; voert de stappen hieronder op volgorde uit, één run tegelijk. |
| `effect_measurement.py` | Effect measurement | Echt verbruik in het geadviseerde tijdvak min de P50-voorspelling → `PATCH /advice/effects`. |
| `feature_builder.py` | Feature builder | Metingen via de Backend API, op een volledig kwartierraster gezet, met kalender en historisch weer. |
| `model_trainer.py` | Model trainer | LightGBM-kwantielmodellen: P10, P50 en P90 voor teruglevering en afname (zes boosters). |
| `model_evaluator.py` | Model evaluator | Scores op een hold-out-periode, vergelijking met `production`, loggen en registreren in MLflow, promoveren. |
| `ses_common.backend_client` | Backend client | Gedeelde client voor de Backend API (`packages/ses-common`). |
| `ses_common.weather` | Weather client | Gearchiveerde weersvoorspellingen per kwartier van Open-Meteo, gecachet op een volume. |

Er is geen model selector: het algoritme is LightGBM, gekozen in de onderzoeksfase.

## Een trainingsrun

1. **Effectmeting** voor adviezen in de geïmporteerde periode, of in de laatste
   `EFFECT_LOOKBACK_DAYS` dagen. Gaat hier iets mis, dan wordt dat gelogd en gaat de training door.
2. **Trainingsset**: alle metingen vanaf `TRAINING_START` via `GET /v1/readings` (14 dagen per
   verzoek), zonder de meters in `EXCLUDE_METERS`. Daarbij komen de kalenderkenmerken en het weer
   (`temperature_2m`, `shortwave_radiation`). Zonder weer stopt de run: er wordt nooit zonder weer
   getraind.
3. **Hold-out**: de laatste `HOLDOUT_DAYS` dagen, maar nooit data die het `production`-model al
   heeft gezien. De hold-out begint na het laatste kwartier waarop `production` is getraind (tag
   `data_until` van de modelversie).
4. **Kandidaat**: getraind op de data vóór de hold-out en beoordeeld op de hold-out:
   - MAE van P50;
   - gemiddelde pinball loss van P10, P50 en P90;
   - dekking van P10–P90;
   - de basislijn is het gemiddelde profiel van de meter.
5. **Beslissing**: de versie wordt gepromoveerd als **alles** hiervan klopt:
   - hij is beter dan de basislijn, voor teruglevering én afname;
   - de dekking van P10–P90 ligt tussen `MIN_COVERAGE` en `MAX_COVERAGE`;
   - de pinball loss is hooguit `PROMOTION_TOLERANCE` slechter dan die van `production`, voor beide doelen.

   Zijn er minder dan `MIN_HOLDOUT_DAYS` dagen nieuwer dan `production`, dan is een eerlijke
   vergelijking niet mogelijk. De versie wordt dan wel geregistreerd, maar niet gepromoveerd.
6. **Definitief model**: opnieuw getraind op alle data, zodat de nieuwste maanden meetellen.
7. **Model registry**: de run (instellingen, scores en beslissing) komt in het experiment
   `ses-training`, en het definitieve model wordt een nieuwe versie van `ses-forecast`. Bij promotie
   krijgt die versie het alias `production`.

Een beheerder kan altijd met de hand promoveren of terugzetten in de MLflow-UI:
http://localhost:5000 → **Models** → `ses-forecast` → zet het alias `production` op een andere versie.

## Endpoints

| Methode | Pad | Aanroeper | Doel |
| --- | --- | --- | --- |
| POST | `/training-runs` | Data processing service, `Bearer <SES_TOKEN_PROCESSING>` | Start een run op de achtergrond → `202 {"status": "queued"}` of `{"status": "already_queued"}` |
| GET | `/health` | Docker, geen token | `{"status": "ok"}` |

Optionele body van `POST /training-runs`:

```json
{"import_id": "…", "period_start": "2026-09-09T00:00:00+00:00", "period_end": "2026-10-10T00:00:00+00:00"}
```

Er draait één run tegelijk. Een trigger tijdens een run zet nog één run in de wachtrij; latere
triggers worden daarbij samengevoegd, omdat elke run toch alle data leest.

## Draaien

De service start automatisch met de dev-container: `training-pipeline` in
`.devcontainer/compose.yaml`, poort 8003, met `--reload` op `src/` en `ses-common`.

De commando's werken in de dev-container en op de host: de Terminal op macOS, of de WSL-terminal op
Windows (zie `.devcontainer/README.md`). Zet de adressen één keer per terminal:

```bash
# dev-container: de tokens staan al klaar
DPS=http://data-processing-service:8000; TRAINING=http://training-pipeline:8003

# host (macOS of WSL): de services zijn bereikbaar via localhost
DPS=http://localhost:8000; TRAINING=http://localhost:8003
SES_TOKEN_FRONTEND=dev-frontend; SES_TOKEN_PROCESSING=dev-processing
```

- Houd de aanhalingstekens rond URL's: zsh (macOS) leest `?` als jokerteken.
- De voorbeelden gebruiken `python3`: op macOS bestaat `python` alleen in een venv.
- De tokens zijn waarden voor lokale ontwikkeling. Gebruik ze nooit buiten de dev-omgeving.

### 1. Metingen in de database zetten

De pipeline leest alleen uit de database. Importeer de CSV dus eerst via de Data processing service
(details: `services/data-processing-service/README.md`).

Na een import start er nog niet vanzelf een training: de training notifier volgt later. Start de
run daarom met de hand (stap 2).

```bash
# optioneel: meters met kapotte data weglaten (waarden boven de limiet worden anders opgeslagen)
grep -v '^GV02,' data/meterdata.csv > data/meterdata_zonder_gv02.csv

# proefrun: controleren, niets opslaan
curl -X POST -H "Authorization: Bearer $SES_TOKEN_FRONTEND" -F "file=@data/meterdata.csv" \
  "$DPS/imports?validate_only=true" -o validatie.json
python3 -c "import json; r=json.load(open('validatie.json')); print(r['status'], r['rows_accepted'], r['rows_rejected'], r['summary'])"

# echt importeren, en de status opvragen tot "succeeded"
curl -X POST -H "Authorization: Bearer $SES_TOKEN_FRONTEND" -F "file=@data/meterdata.csv" "$DPS/imports"
curl -s -H "Authorization: Bearer $SES_TOKEN_FRONTEND" "$DPS/imports/<import_id>" \
  | python3 -c "import json,sys; r=json.load(sys.stdin); print(r['status'], r['rows_accepted'], r['simultaneity_quarters'])"
```

Voorbeeld met de export van Benthuizen van 9 okt 2026, zonder GV02:

- proefrun: `validated 840911 0 {'above_limit': 2, 'gap': 134, 'partial_period': 40}`;
- import, na een paar minuten: `succeeded 840911 28700`.

### 2. Een run starten

```bash
# via de API, zoals de Data processing service het straks doet
curl -X POST -H "Authorization: Bearer $SES_TOKEN_PROCESSING" "$TRAINING/training-runs"   # {"status":"queued"}
docker compose -p ses-dev logs -f training-pipeline | grep -v /health                     # Ctrl+C stopt het meekijken

# of één keer op de voorgrond, in de terminal van de dev-container
python -m training_pipeline
EXCLUDE_METERS=GV02 python -m training_pipeline
```

### 3. Wat je in de log ziet

Dit is de eerste run van 8 dec 2026, die ongeveer 2 minuten duurde:

| Log | Stap |
| --- | --- |
| `POST /training-runs HTTP/1.1" 202 Accepted` | De run staat in de wachtrij. |
| `GET .../v1/advice?...` | 1. Effectmeting (nog geen adviezen). |
| `GET .../v1/readings?start=...` | 2. Metingen vanaf `TRAINING_START`. Verzoeken zonder data zijn normaal. |
| `Fetched 840911 readings from the Backend API` | 2. Daarna komen de kalenderkenmerken en het weer erbij. |
| `No production model yet (RESOURCE_DOES_NOT_EXIST)` | 3. Eerste run: er is nog geen model om mee te vergelijken. |
| `to_grid_kwh: candidate MAE P50 0.1366 (baseline 0.1893), pinball 0.0423` | 4. Score op de hold-out: 1 − 0,1366 / 0,1893 = 28% beter dan de basislijn. |
| `from_grid_kwh: candidate MAE P50 0.2308 (baseline 0.2446), pinball 0.0944` | 4. 6% beter dan de basislijn. |
| `Registered ses-forecast version 1, promoted: True (...)` | 5–7. Het definitieve model, getraind op alle data, is geregistreerd en gepromoveerd. |

Twee meldingen zijn onschuldig:

- **`Failed to import Git`**: MLflow kan de commit niet vastleggen, omdat er in het image geen git
  zit. Zet `GIT_PYTHON_REFRESH: quiet` in de environment van `training-pipeline` om de melding stil te zetten.
- **`GET /health`, om de paar seconden**: Docker controleert of de container nog leeft.

### 4. Resultaat

- http://localhost:5000 → **Experiments** → `ses-training`: één run per training,
  `training-<datum van de laatste data>`. Je ziet:
  - de instellingen;
  - de scores per doel;
  - de aantallen rijen (`data_rows_read`, `data_rows_invalid`, `data_quarters_missing`, …);
  - de beslissing (tag `promoted` en de reden).
- **Models** → `ses-forecast`: de versies, het alias `production`, en de tags `data_from` en `data_until`.

Het `production`-model laden in Python (dev-container):

```python
import mlflow

mlflow.set_tracking_uri("http://mlflow:5000")
model = mlflow.pyfunc.load_model("models:/ses-forecast@production")
```

Bij een volgende export herhaal je stap 1 t/m 3. De nieuwe versie wordt dan vergeleken met
`production`, op dagen die geen van beide modellen heeft gezien (zie stap 3 van
[Een trainingsrun](#een-trainingsrun)).

## Instellingen

| Variabele | Standaard | Betekenis |
| --- | --- | --- |
| `BACKEND_API_URL` | – (verplicht) | Backend API, bijvoorbeeld `http://backend-api:8001/v1` |
| `SES_TOKEN_TRAINING` | – (verplicht) | Token van deze service voor de Backend API |
| `SES_TOKEN_PROCESSING` | – (verplicht) | Token waarmee de Data processing service `POST /training-runs` aanroept |
| `MLFLOW_TRACKING_URI` | `http://mlflow:5000` | Model registry |
| `MLFLOW_EXPERIMENT` | `ses-training` | Experiment voor de runs |
| `MLFLOW_MODEL_NAME` | `ses-forecast` | Geregistreerd model |
| `MLFLOW_PRODUCTION_ALIAS` | `production` | Alias dat de forecast pipeline laadt |
| `TRAINING_START` | `2024-01-01` | Metingen vanaf deze datum |
| `EXCLUDE_METERS` | leeg | Meters die niet meedoen, gescheiden door komma's (`GV02`) |
| `HOLDOUT_DAYS` | `60` | Lengte van de hold-out-periode |
| `MIN_HOLDOUT_DAYS` | `14` | Minimaal aantal nieuwe dagen voor een vergelijking met `production` |
| `PROMOTION_TOLERANCE` | `0.01` | Toegestane pinball loss boven die van `production` (1%) |
| `MIN_COVERAGE`, `MAX_COVERAGE` | `0.60`, `0.95` | Aannemelijk deel van de echte waarden tussen P10 en P90 |
| `EFFECT_LOOKBACK_DAYS` | `180` | Periode van de effectmeting als er geen triggerperiode is |
| `WEATHER_CACHE_DIR` | `/tmp/ses-weather` | Cache van het historische weer (volume `training-weather-cache`) |
| `BACKEND_TIMEOUT` | `120` | Seconden per verzoek aan de Backend API |

Weerlocatie en Open-Meteo-adressen: zie `packages/ses-common/README.md`.

**Een instelling blijvend wijzigen:** pas de `environment` van `training-pipeline` aan in
`.devcontainer/compose.yaml`, en maak de container opnieuw aan vanuit de root van de repo (op de host):

```bash
docker compose -f .devcontainer/compose.yaml up -d training-pipeline
```

**Voor één run:** zet de variabele voor het commando, zoals `EXCLUDE_METERS=GV02 python -m training_pipeline`.

## Tests

```bash
cd services/training-pipeline && pytest -v
```

De tests gebruiken een nep-Backend API, nepweer en een lokale MLflow met SQLite
(`ses_common.testing`). Ze hebben dus geen internet, database of draaiende service nodig.

Ze dekken deze gevallen:

- een eerste run;
- een run zonder nieuwe data;
- een vergelijking met `production` na een nieuwe import;
- een slechtere kandidaat;
- uitgesloten meters;
- ontbrekend weer;
- een `production`-model dat niet te laden is;
- de effectmeting;
- de API.

## Problemen oplossen

| Melding | Oplossing |
| --- | --- |
| `Failed to connect` | De services draaien niet: controleer met `docker compose -p ses-dev ps`. |
| `401` | Verkeerd token. Gebruik `$SES_TOKEN_PROCESSING` voor `/training-runs`. |
| `{"status": "already_queued"}` | Er loopt al een run. Er staat er nog één in de wachtrij, en die leest ook de nieuwste data. |
| De run stopt bij het weer | Open-Meteo is niet bereikbaar. Zonder weer wordt er nooit getraind; probeer het later opnieuw. |
| `Not enough data for training and a hold-out` | Er staat te weinig data in de database. Importeer eerst meer. |
| `No valid readings to train on` | Er staat nog niets in de database, of `TRAINING_START` ligt na de data. Importeer eerst (stap 1). |
| `promoted: False` | Zie de reden in de log of de tag in MLflow: niet beter dan de basislijn, een onaannemelijke dekking, slechter dan `production`, of te weinig nieuwe dagen. |
| `zsh: no matches found` / `command not found: python` | Zet de URL tussen aanhalingstekens, of gebruik `python3`. |

## Bekende beperkingen

- **Geen automatische start.** Een training start nog niet vanzelf na een import: de training
  notifier in de Data processing service moet nog gebouwd worden.
- **Waarden boven de limiet tellen mee.** De Data processing service slaat ze op met alleen een
  waarschuwing. Laat kapotte meters weg vóór het importeren, of zet ze in `EXCLUDE_METERS`.
- **Geen commit in MLflow.** Een run legt niet vast met welke commit hij is gemaakt, omdat er geen
  git in het image zit.

Verkennende notebooks staan in `notebooks/` (geen productiecode).