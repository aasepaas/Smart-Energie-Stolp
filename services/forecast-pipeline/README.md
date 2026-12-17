# Forecast pipeline

Container **Forecast pipeline** (Python, LightGBM, MLflow client). Elke avond om 20:00 voorspelt
hij voor morgen de teruglevering en de afname van elke deelnemer, per kwartier, met P10, P50 en
P90. Hij gebruikt daarvoor het `production`-model uit de model registry en de weersverwachting.
Daarna haalt hij de day-ahead-prijzen op en maakt hij per deelnemer de top 3 adviezen: wanneer
een apparaat het beste aan kan, binnen de tijden die de deelnemer heeft opgegeven.

## Componenten (C4 3.5)

| Module | Component | Wat het doet |
| --- | --- | --- |
| `scheduler.py` | Run scheduler | Start elke avond om `RUN_TIME` een run en voert de stappen hieronder op volgorde uit. |
| `model_loader.py` | Model loader | Laadt de versie met het alias `production` uit MLflow, bij elke run opnieuw. |
| `weather_client.py` | Weather client | Weersverwachting per kwartier van Open-Meteo, met dezelfde variabelen en tijdsindeling als bij het trainen (`ses_common.weather`). |
| `forecaster.py` | Forecaster | P10/P50/P90 per meter en kwartier, opgeteld per deelnemer en voor de gemeenschap. |
| `price_client.py` | Price client | Day-ahead-prijzen (EPEX) per kwartier van de Energy-Charts API. |
| `optimizer.py` | Optimizer | Zoekt voor elk flexibel apparaat het beste starttijdstip binnen zijn tijdvak. |
| `ranker.py` | Ranker | Geeft elk advies een impact en kiest de top 3 per deelnemer. |
| `ses_common.backend_client` | Backend client | Leest meters, deelnemers en apparaten, en schrijft voorspellingen, prijzen en adviezen (`packages/ses-common`). |

De optimizer en de ranker samen zijn de adviesgenerator.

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
6. **Prijzen**: de day-ahead-prijzen van morgen per kwartier, van Energy-Charts, anders van
   EnergyZero, anders uit de database (zie [Prijzen](#prijzen)). Nieuwe prijzen gaan naar
   `PUT /v1/energy-prices`. Zijn er nergens prijzen, dan gaat de run door en kijkt het advies
   alleen naar het overschot.
7. **Optimizer**: elk apparaat uit `GET /v1/appliances` krijgt het beste starttijdstip binnen zijn
   tijdvak (zie [Advies](#advies)).
8. **Ranker**: per deelnemer de top 3, naar `PUT /v1/advice`. Draait de run nog een keer voor
   dezelfde dag, dan wordt het advies bijgewerkt; feedback en gemeten effect blijven staan.

**Meters zonder deelnemer** worden wel voorspeld en tellen mee in de samenvatting voor de
gemeenschap, maar worden niet opgeslagen, want de database bewaart voorspellingen per deelnemer.
Koppel meters aan deelnemers met `PUT /v1/meters/{meter_reference}/participant` in de Frontend API.

**Over het optellen**: de som van de P50's is een goede schatting van het totaal. De som van de
P10's is lager dan de echte P10 van het totaal, en de som van de P90's hoger, omdat niet alle meters
tegelijk meevallen of tegenvallen. Voor een deelnemer met één meter maakt dat niets uit.

## Advies

Een apparaat (tabel `participant_appliances`) heeft een tijdvak, een vermogen en een looptijd.
Bijvoorbeeld de demo-wasmachine uit `database/seed/seed_demo.py`: hij mag om 08:00 beginnen, moet om
20:00 klaar zijn en draait 120 minuten op 2,0 kW. Dat is 2,0 × 2 = 4 kWh per run. Elke start op het
kwartier die op tijd klaar is, is een kandidaat: hier 08:00 tot en met 18:00. Het advies wordt nooit
een tijd buiten het tijdvak.

Elke kandidaat krijgt een score:

```
score = gedeelde kWh + ADVICE_PRICE_WEIGHT x besparing in euro
```

| Deel | Betekenis |
| --- | --- |
| gedeelde kWh | Het deel van het verbruik dat het verwachte overschot van de gemeenschap (teruglevering min afname) kan dekken, kwartier voor kwartier. Het apparaat gebruikt zijn vermogen de hele looptijd: 2,0 kW is 0,5 kWh per kwartier. |
| besparing | Hoeveel goedkoper dan starten op een gemiddeld moment in het tijdvak, tegen de day-ahead-prijs. |

De prijs telt licht mee: met de standaardwaarde 1 is 1 euro besparing evenveel waard als 1 kWh
gedeeld. Is er geen overschot, zoals 's nachts en vaak in de winter, dan kiest het advies het
goedkoopste moment.

**Overschot**: standaard is dat de teruglevering P10 min de afname P50 (`ADVICE_SURPLUS_QUANTILE=p10`,
zoals in het C4-model). Dat is voorzichtig: het advies rekent alleen met zonnestroom die er vrijwel
zeker is. Met `p50` rekent het met de verwachte teruglevering, en dan komen er meer adviezen met
impact.

**Apparaten delen het overschot.** Twee wasmachines kunnen niet allebei dezelfde kWh gebruiken. De
optimizer plant daarom eerst het apparaat met de hoogste score. Dat haalt het overschot weg dat het
gebruikt, en daarna worden de rest opnieuw gepland. Grote apparaten, zoals een elektrische auto,
komen dus meestal eerst. Dit is geen exact optimum (het C4-model noemt een MILP met PuLP), maar het
is snel, heeft geen solver nodig, en elk advies is goed uit te leggen.

**Tijdvak over middernacht**: is de eindtijd vroeger dan de begintijd (een auto van 22:00 tot
07:00), dan loopt het tijdvak door tot de volgende ochtend. Voor die ochtend is er nog geen
voorspelling of prijs. Het overschot telt daar als 0, en een ontbrekende prijs telt als de
gemiddelde prijs.

**Ranker**: per deelnemer maximaal 3 adviezen, gesorteerd op score:

- **impact**: `high` vanaf 3 kWh gedeeld, `medium` vanaf 1 kWh, anders `low` (dezelfde grenzen als
  `seed_demo.py`);
- **geen advies**: een apparaat dat geen overschot gebruikt en minder dan 1 cent bespaart;
- **apparaat past niet**: een apparaat waarvan de looptijd langer is dan het tijdvak, krijgt geen
  advies en staat in de log.

Het acceptatiemodel uit het C4-model bestaat nog niet. Daarom is `acceptance_probability` leeg en
telt de kans dat een advies wordt opgevolgd nog niet mee.

**Apparaten lezen**: de optimizer leest per rij van `GET /v1/appliances`:

| Veld | Gebruik |
| --- | --- |
| `id` | Wordt `appliance_id` van het advies, zodat de web app de naam kan tonen. |
| `category`, `name` | Soort en naam. Een deelnemer kan meer apparaten van één soort hebben, bijvoorbeeld twee warmtepompen; elk krijgt een eigen advies. |
| `earliest_start`, `latest_end` | Tijdvak in Nederlandse tijd. Is de eindtijd vroeger dan de begintijd, dan loopt het door tot de volgende dag. |
| `min_run_minutes` | Eén aaneengesloten run. |
| `power_kw` | Vermogen. De energie van een run is het vermogen maal de looptijd. |

### Prijzen

De price client probeert drie bronnen, in deze volgorde, en neemt de eerste die prijzen heeft:

| # | Bron | Verzoek |
| --- | --- | --- |
| 1 | Energy-Charts (Fraunhofer ISE), de "Apex data API" van het C4-model | `GET https://api.energy-charts.info/price?bzn=NL&start=2026-12-12&end=2026-12-12` |
| 2 | EnergyZero, dezelfde EPEX-prijzen | `GET https://public.api.energyzero.nl/public/v1/prices?energyType=ENERGY_TYPE_ELECTRICITY&date=12-12-2026&interval=INTERVAL_QUARTER` |
| 3 | De database: prijzen van een eerdere run voor dezelfde dag | `GET /v1/energy-prices` van de Backend API |

- **Opnieuw proberen**: elke API krijgt `PRICE_ATTEMPTS` pogingen (standaard 3), met
  `PRICE_RETRY_SECONDS` seconden ertussen (standaard 20). Een API die antwoordt dat er nog geen
  prijzen zijn, wordt niet opnieuw gevraagd; dan is de volgende bron aan de beurt.
- **Opslaan**: prijzen van een API worden opgeslagen, prijzen uit de database niet (die staan er
  al). In de samenvatting staat bij `prices` de `source`: `energy-charts`, `energyzero` of
  `database`.
- **EnergyZero**: de pipeline gebruikt de lijst `base`, de marktprijs zonder btw in EUR/kWh, zodat
  de prijs gelijk is aan die van Energy-Charts. Het formaat komt uit de broncode van de
  open-source client `python-energyzero` (versie 5.1.1); er is geen officiële documentatie.

- **Eenheid**: het antwoord is in EUR/MWh. De pipeline slaat EUR/kWh op, zonder btw en
  energiebelasting.
- **Per uur**: een antwoord per uur wordt over de vier kwartieren verdeeld.
- **Wanneer**: de prijzen voor morgen komen in de vroege middag, dus om 20:00 zijn ze er.
- **Hoe vaak**: de publieke API staat maar een paar verzoeken per minuut toe. Eén run per avond
  is genoeg.
- **Licentie**: controleer de licentie voor biedzone NL op api.energy-charts.info voordat de
  prijzen buiten het project worden getoond.

## Draaien

De service start automatisch met de dev-container (`forecast-pipeline` in
`.devcontainer/compose.yaml`) en wacht dan tot `RUN_TIME`. Hij heeft geen poort en geen
`--reload`: start de container opnieuw na een wijziging in de code.

```bash
# in de dev-container (de omgevingsvariabelen staan al klaar)
python -m forecast_pipeline --dry-run                       # morgen voorspellen, niets opslaan
python -m forecast_pipeline --dry-run --csv voorspelling.csv  # ook per meter in een CSV, met Nederlandse tijd
python -m forecast_pipeline --dry-run --advice-csv advies.csv  # ook de adviezen in een CSV
python -m forecast_pipeline --dry-run --verbose             # elk advies ook in de log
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
| `prices` | Aantal kwartieren met een prijs, de laagste en hoogste prijs in EUR/kWh, en de opgeslagen rijen. `null` zonder prijzen. |
| `advice` | Aantal apparaten, apparaten die niet in hun tijdvak passen, adviezen, deelnemers met advies, het aantal per impact, en de opgeslagen adviezen. |

In `--advice-csv` staat per advies: deelnemer, rang, apparaat (id, naam en soort), tijdvak, looptijd, kWh, start en eind
in Nederlandse tijd, impact, verwachte gedeelde kWh, kosten, besparing en score.

Wat je in de log ziet:

| Log | Stap |
| --- | --- |
| `Next forecast run at 2026-12-09T20:00:00+01:00` | Het schema wacht tot de volgende avond. |
| `Loaded ses-forecast/1 (alias production, 42 meters, trained on data until ...)` | 1. Het model is geladen. |
| `... meters are not linked to a participant; their forecast is not stored: ...` | 2. Koppel deze meters aan een deelnemer. |
| `Weather forecast for 96 quarters at 52.08, 4.55 (temperature_2m, shortwave_radiation)` | 3. Het weer is opgehaald. |
| `Prices from energy-charts, attempt 1 of 3 failed: ...` | 6. Een poging mislukte; na 20 seconden volgt de volgende. |
| `Day-ahead prices for 2026-12-10 from energyzero: 96 quarters, 0.052 to 0.231 EUR/kWh` | 6. De prijzen zijn opgehaald, met de bron. |
| `No day-ahead prices for ... from energy-charts or energyzero or the database` | 6. Nergens prijzen; de run gaat door en het advies kijkt alleen naar het overschot. |
| `... appliance(s) do not fit in their own window and get no advice` | 7. De looptijd is langer dan het tijdvak. |
| `Forecast 2026-12-10 with ses-forecast/1: feed-in ... kWh, consumption ... kWh, ...` | 4–5. De voorspelling, en hoeveel rijen er zijn opgeslagen. |
| `Advice for 2026-12-10: 12 advice for 5 participants (2 high, 4 medium, 6 low) from 9 appliances; 12 written` | 7–8. De adviezen. Met `--verbose` staat elk advies apart in de log. |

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
| `PRICE_API_URL` | `https://api.energy-charts.info` | Eerste prijs-API; leeg = overslaan |
| `PRICE_FALLBACK_URL` | `https://public.api.energyzero.nl` | Tweede prijs-API (EnergyZero); leeg = overslaan |
| `PRICE_BIDDING_ZONE` | `NL` | Biedzone (alleen Energy-Charts) |
| `PRICE_TIMEOUT` | `30` | Seconden per verzoek aan een prijs-API |
| `PRICE_ATTEMPTS` | `3` | Pogingen per prijs-API |
| `PRICE_RETRY_SECONDS` | `20` | Seconden tussen twee pogingen |
| `ADVICE_SURPLUS_QUANTILE` | `p10` | Teruglevering voor het overschot: `p10` (voorzichtig) of `p50` |
| `ADVICE_PRICE_WEIGHT` | `1.0` | Hoeveel kWh gedeeld 1 euro besparing waard is in de score |
| `ADVICE_IMPACT_HIGH_KWH` | `3.0` | Vanaf zoveel gedeelde kWh is een advies `high` |
| `ADVICE_IMPACT_MEDIUM_KWH` | `1.0` | Vanaf zoveel gedeelde kWh is een advies `medium` |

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
- prijzen: per kwartier en per uur, de dag met 100 kwartieren, ontbrekende prijzen en fouten;
  EnergyZero; de volgorde van de bronnen, opnieuw proberen, en de prijzen uit de database;
- optimizer: de wasmachine in het overschot en op tijd klaar, alleen het deel in het overschot,
  zonder overschot het goedkoopste moment, apparaten die het overschot delen, een tijdvak over
  middernacht, een apparaat dat niet past, en een rij van de Backend API;
- ranker: de top 3 met impact, geen advies als het niets oplevert, en de acceptatiekans;
- de hele run met adviezen, zonder prijzen, met `--dry-run` en zonder apparaten;
- de command line, ook `--advice-csv`;
- het avondschema: de volgende runtijd, de zomertijd, en dat een mislukte run het schema niet stopt.

## Problemen oplossen

| Melding | Oplossing |
| --- | --- |
| `No version of ses-forecast has the alias production yet` | Draai eerst een training (`services/training-pipeline`). |
| `The model was trained with other features than ses-common builds now` | Het model past niet bij deze versie van `ses-common`: draai een nieuwe training. |
| `Weather is missing ...` of `Request to ... failed` | Open-Meteo is niet bereikbaar. Zonder weer is er geen voorspelling; probeer het later opnieuw. |
| `rows_written: 0` en `participants: 0` | Geen enkele meter is gekoppeld aan een deelnemer (zie `unlinked_meters`). |
| `rows_written: 0` en `participants` > 0 | `--dry-run`, of de voorspelling voor deze avond bestond al (de eerste run telt). |
| `"advice": 0` met apparaten | Geen overschot en geen prijzen uit één van de drie bronnen, dus het advies levert niets op. Kijk naar `prices` en de waarschuwingen erboven, of probeer `ADVICE_SURPLUS_QUANTILE=p50`. |
| `PUT /advice returned 422` | Een veld van het advies past niet bij `AdviceItem` van de Backend API, bijvoorbeeld een nieuwe soort apparaat die daar nog niet in staat. |
| `too many requests (429)` | De prijs-API is te vaak gevraagd; wacht een minuut. |
| `401` | Verkeerd token: controleer `SES_TOKEN_FORECAST`. |

## Bekende beperkingen

- **Geen acceptatiemodel.** De kans dat een advies wordt opgevolgd, telt nog niet mee.
- **Gretig plannen.** De optimizer plant apparaat voor apparaat, en zoekt geen exact optimum.
- **Eén run per apparaat per dag.** Een apparaat dat twee keer per dag draait, krijgt één advies.
- **Groothandelsprijs.** De prijs is zonder btw, energiebelasting en opslag van de leverancier.
- **Alleen per deelnemer opgeslagen.** Meters zonder deelnemer worden niet opgeslagen.
- **Een tweede run op dezelfde avond verandert niets,** ook niet met een nieuwer model.
- **Eén weerpunt.** De weersverwachting is één punt (Benthuizen) voor alle deelnemers.
