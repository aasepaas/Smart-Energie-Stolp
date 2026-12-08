// All user-facing text of the web app, in Dutch (the language of the participants and
// the client). Code and identifiers stay in English; keep new UI text in this file.

import type { ApplianceCategory } from './api/types'

export const texts = {
  appTitle: 'Smart Energie Stolp',

  theme: {
    label: { dark: 'Donkere modus', light: 'Lichte modus' },
    switchTo: { dark: 'Wissel naar donkere modus', light: 'Wissel naar lichte modus' },
  },

  admin: {
    area: 'Beheer',
    navLabel: 'Beheer',
    community: 'Energiestolp',
    participants: 'Deelnemers',
    settings: 'Instellingen',
    demoNote: 'Demo: inloggen zonder controle',
    logout: 'Uitloggen',
  },

  participantNav: {
    navLabel: 'Mijn omgeving',
    tomorrow: 'Morgen',
    usage: 'Mijn verbruik',
    savings: 'Besparing',
    logout: 'Uitloggen',
  },

  login: {
    title: 'Inloggen',
    intro: 'Deelnemers zien hier hun advies voor morgen, hun verbruik en hun besparing. De beheerder komt in het beheer.',
    email: 'E-mailadres',
    password: 'Wachtwoord',
    submit: 'Inloggen',
    demoNote: (adminEmail: string) =>
      `Demo: inloggen werkt nog zonder controle. Met ${adminEmail} kom je in het beheer. Met een adres als p02@example.org zie je deelnemer P02; met een ander adres de eerste deelnemer met apparaten.`,
    emailRequired: 'Vul je e-mailadres in.',
  },

  communityPage: {
    title: 'Overzicht Energiestolp',
    intro: 'Meterdata importeren en de gelijktijdigheid en voorspelling van de hele gemeenschap bekijken.',
  },

  settingsPage: {
    title: 'Instellingen',
    intro: 'Parameters waarmee de besparing van deelnemers en van de Stolp wordt berekend.',
    tariffsTitle: 'Energieprijzen',
    tariffsIntro:
      'We vergelijken het Energie Stolp-contract met een gewoon dynamisch contract. Bij een dynamisch contract betaal je de uurprijs van de stroommarkt plus een opslag. Zonnestroom die binnen de Stolp wordt gedeeld, kost het Stolp-tarief.',
    stolpTariff: 'Stolp-tarief (euro per kWh)',
    stolpHelp: 'Wat een deelnemer betaalt voor zonnestroom die hij binnen de Stolp van zijn buren gebruikt.',
    surcharge: 'Opslag dynamisch contract (euro per kWh)',
    surchargeHelp: 'Energiebelasting, btw en de marge van de leverancier bovenop de uurprijs.',
    example: (price: string, dynamic: string, stolp: string, saving: string) =>
      `Voorbeeld: bij een uurprijs van ${price} kost een kWh met een dynamisch contract ${dynamic} en binnen de Stolp ${stolp}. Dat scheelt ${saving} per kWh.`,
    save: 'Opslaan',
    saved: 'Opgeslagen. De nieuwe prijzen gelden direct voor alle berekeningen.',
    invalid: 'Vul voor beide prijzen een getal tussen 0 en 2 euro in.',
  },

  categories: {
    transport: 'Elektrische auto',
    heat_pump: 'Warmtepomp',
    air_conditioning: 'Airco',
    washing_machine: 'Wasmachine',
    dishwasher: 'Vaatwasser',
    tumble_dryer: 'Wasdroger',
    water_heater: 'Elektrische boiler',
    other: 'Overig',
  } satisfies Record<ApplianceCategory, string>,

  participantsPage: {
    title: 'Deelnemers beheren',
    intro: 'Alle deelnemers in één overzicht. Klik op een deelnemer om meters en apparaten aan te passen.',
    periodNote: (from: string, to: string) => `Cijfers over ${from} t/m ${to}.`,
    empty: 'Nog geen deelnemers.',
    newName: 'Naam nieuwe deelnemer',
    add: 'Toevoegen',
    count: (n: number) => (n === 1 ? '1 deelnemer' : `${n} deelnemers`),
    columns: {
      name: 'Deelnemer',
      meters: 'Meters',
      appliances: 'Flexibele apparaten',
      consumption: 'Afname (kWh)',
      feedIn: 'Teruglevering (kWh)',
      shared: 'Uit de Stolp',
      advice: 'Adviezen opgevolgd',
    },
    none: '–',
    backToList: '← Alle deelnemers',
    notFound: 'Deze deelnemer bestaat niet (meer).',
    name: 'Naam',
    save: 'Opslaan',
    saved: 'Opgeslagen.',
    remove: 'Verwijderen',
    confirmDelete: (name: string) =>
      `Deelnemer "${name}" verwijderen? Accounts, apparaten, voorspellingen en adviezen van deze deelnemer verdwijnen ook. De meters en metingen blijven, maar zijn dan niet meer gekoppeld.`,
    viewAsParticipant: 'Bekijk het scherm van deze deelnemer',
    metersTitle: 'Meters',
    noMeters: 'Nog geen meters gekoppeld.',
    unlink: 'ontkoppelen',
    linkMeter: 'Meter koppelen',
    chooseMeter: 'Kies een ongekoppelde meter',
    noUnlinkedMeters: 'Er zijn geen ongekoppelde meters. Nieuwe meters verschijnen na een import.',
    link: 'Koppelen',
    appliancesTitle: 'Flexibele apparaten',
    appliancesIntro:
      'Een deelnemer kan meerdere apparaten van dezelfde soort hebben; geef ze dan elk een eigen naam. Past een apparaat bij geen enkele soort, kies dan Overig en zeg in de naam wat het is. De comfortgrenzen bepalen binnen welk tijdvak een advies mag vallen; een tijdvak mag over middernacht lopen.',
    noAppliances: 'Nog geen apparaten.',
    applianceColumns: {
      name: 'Naam',
      category: 'Soort',
      power: 'Vermogen (kW)',
      earliest: 'Vroegste start',
      latest: 'Uiterlijk klaar',
      minRun: 'Looptijd (min)',
    },
    addAppliance: 'Apparaat toevoegen',
    chooseCategory: 'Kies een soort',
    namePlaceholder: 'Bijv. zwembadpomp',
    nameRequired: 'Geef het apparaat een naam.',
  },

  participantPage: {
    demoLabel: 'Demo',
    demoDay: 'Doe alsof het is:',
    demoTime: (time: string) => `na ${time}`,
    noParticipants: 'Nog geen deelnemers. Voeg ze toe in de beheeromgeving.',
    notFound: 'Deze deelnemer bestaat niet (meer). Log opnieuw in.',
    greeting: (name: string) => `Hallo ${name}`,
    intro: (today: string, time: string) => `Het is ${today}, na ${time}.`,

    tomorrowTitle: (day: string) => `Je advies voor morgen, ${day}`,
    madeAt: (day: string, time: string) =>
      `Gemaakt op ${day} om ${time}. Elke dag om ${time} maken we een nieuwe voorspelling voor de volgende dag, zodra de stroomprijzen voor die dag bekend zijn.`,
    notYet: (time: string) => `Er is nog geen voorspelling voor morgen. Die komt elke dag om ${time}.`,
    noAdvice: 'Voor morgen hebben we geen advies. Er is naar verwachting weinig zonnestroom over, dus je hoeft niets te verschuiven.',
    action: {
      transport: 'Laad je elektrische auto',
      heat_pump: 'Laat je warmtepomp extra verwarmen',
      air_conditioning: 'Laat je airco koelen',
      washing_machine: 'Zet de wasmachine aan',
      dishwasher: 'Zet de vaatwasser aan',
      tumble_dryer: 'Gebruik de wasdroger',
      water_heater: 'Laat de boiler opwarmen',
      other: 'Zet dit apparaat aan',
    } satisfies Record<ApplianceCategory, string>,
    adviceWhy: 'Je gebruikt dan zonnestroom van je buren in plaats van stroom van het net.',
    adviceSaving: (euro: string) => `Dat scheelt je ongeveer ${euro}.`,

    sunTitle: 'Wanneer is er morgen zonnestroom over?',
    sunWindow: (from: string, to: string) => `Naar verwachting is er morgen zonnestroom over in de Stolp tussen ${from} en ${to}.`,
    noSun: 'Morgen is er naar verwachting nauwelijks zonnestroom over in de Stolp.',
    sunIntro: 'Hoe hoger de staaf, hoe meer zonnestroom er naar verwachting over is. Dat is het beste moment voor apparaten die kunnen wachten. We tellen hiervoor de voorspellingen van alle deelnemers bij elkaar op.',
    sunChartLabel: 'Staafdiagram: verwachte zonnestroom die morgen per uur over is in de Stolp',
    surplus: 'Verwachte zonnestroom over',
    usageTitle: 'Jouw verwachte verbruik morgen',
    usageIntro: 'Zo verwachten we dat je morgen stroom van het net gebruikt, per uur. Leg dit naast de zonnestroom hierboven: verbruik dat je naar de zonnige uren verschuift, komt van je buren.',
    usageChartLabel: 'Staafdiagram: jouw verwachte stroomverbruik van het net per uur voor morgen',
    usage: 'Jouw verwachte verbruik',
    noUsage: 'Voor morgen is er nog geen voorspelling van je verbruik.',

    priceTitle: 'Wat stroom van het net morgen kost',
    priceIntro: 'De prijzen voor morgen zijn sinds vandaag bekend. Dit is wat je per kWh zou betalen met een gewoon dynamisch contract, inclusief belastingen.',
    cheapest: (from: string, to: string) => `Morgen is stroom van het net het goedkoopst tussen ${from} en ${to}.`,
    noPrices: 'De stroomprijzen voor morgen zijn nog niet bekend.',
    ownUse: (kwh: string, from: string, to: string) =>
      `We verwachten dat je morgen ongeveer ${kwh} stroom van het net gebruikt, het meest tussen ${from} en ${to}.`,
    chartLabel: 'Staafdiagram: stroomprijs van het net per uur voor morgen, in cent per kWh',
    price: 'Prijs per uur',
    adviceWindow: 'Jouw advies',
    cents: (value: string) => `${value} ct per kWh`,

    savingsTitle: 'Wat het je tot nu toe oplevert',
    savingsPeriod: (from: string, to: string) => `Van ${from} tot en met vandaag, ${to}`,
    saved: 'bespaard',
    savedNothing: 'In deze periode heb je nog geen zonnestroom uit de Stolp gebruikt.',
    savingsText: (kwh: string, dynamic: string, stolp: string) =>
      `Je gebruikte ${kwh} zonnestroom van je buren. Met een gewoon dynamisch contract had die stroom ${dynamic} gekost, met je Energie Stolp-contract ${stolp}.`,
    followedText: (followed: number, total: number, kwh: string) =>
      `Je volgde ${followed} van de ${total} adviezen op. Daardoor werd ongeveer ${kwh} extra zonnestroom in de buurt gebruikt.`,
    noAdviceInPeriod: 'In deze periode waren er geen adviezen voor jou.',

    communityTitle: 'Samen in de Energie Stolp',
    communitySaved: 'samen bespaard',
    communityText: (share: string) =>
      `Alle deelnemers samen. Van de zonnestroom die in de Stolp werd opgewekt, werd ${share} ook in de buurt gebruikt.`,

    howTitle: 'Hoe rekenen we dit uit?',
    howText: (surcharge: string, stolp: string) =>
      `We vergelijken met een gewoon dynamisch contract: daar betaal je de uurprijs van de stroommarkt plus ongeveer ${surcharge} per kWh aan belastingen en opslag. Zonnestroom die je binnen de Stolp van je buren gebruikt, kost met het Energie Stolp-contract ${stolp} per kWh. De bedragen zijn een indicatie.`,
    missingPrices: 'Voor een deel van de periode zijn nog geen prijzen bekend; die kwartieren tellen niet mee.',
  },

  historyPage: {
    title: 'Mijn verbruik',
    intro: 'Hoeveel stroom je gebruikte en hoeveel daarvan zonnestroom van je buren was.',
    kindLabel: 'Bekijk per',
    kinds: { day: 'Dag', week: 'Week', month: 'Maand', year: 'Jaar' },
    previous: { day: 'Vorige dag', week: 'Vorige week', month: 'Vorige maand', year: 'Vorig jaar' },
    next: { day: 'Volgende dag', week: 'Volgende week', month: 'Volgende maand', year: 'Volgend jaar' },
    chooseDate: 'Kies een datum',
    chooseDateHelp: 'Je ziet de dag, week, maand of het jaar waarin deze datum valt.',
    summary: (total: string, shared: string, share: string) =>
      `Je gebruikte ${total} stroom van het net. Daarvan was ${shared} (${share}) zonnestroom van je buren in de Stolp.`,
    feedIn: (kwh: string) => `Je leverde zelf ${kwh} zonnestroom terug.`,
    noFeedIn: 'Je leverde in deze periode geen stroom terug.',
    empty: 'Voor deze periode zijn er (nog) geen metingen.',
    chartTitle: { quarter: 'Je verbruik per kwartier', day: 'Je verbruik per dag', month: 'Je verbruik per maand' },
    chartLabel: 'Gestapeld staafdiagram: je stroomverbruik, verdeeld in zonnestroom van je buren en overige stroom van het net',
    fromStolp: 'Zonnestroom van je buren',
    fromElsewhere: 'Overige stroom van het net',
    showTable: 'Toon als tabel',
    columns: { when: 'Wanneer', total: 'Verbruik (kWh)', shared: 'Van je buren (kWh)', feedIn: 'Teruggeleverd (kWh)' },
    adminTitle: 'Verbruik',
  },

  common: {
    loading: 'Laden…',
  },

  import: {
    title: 'Meterdata importeren',
    intro: 'Upload hier als beheerder de CSV-export met meterdata. Die export haal je een paar keer per jaar op bij de netbeheerder. De import draait op de achtergrond.',
    chooseFile: 'CSV-bestand',
    submit: 'Importeren',
    uploading: 'Bestand wordt verstuurd…',
    processing: 'Bezig met importeren…',
    succeeded: (rows: number, newMeters: number) =>
      `Import geslaagd: ${rows.toLocaleString('nl-NL')} rijen opgeslagen, ${newMeters} nieuwe meters.`,
    failed: (message: string | null) => `Import mislukt${message ? `: ${message}` : '.'}`,
    duplicate: 'Dit bestand is al eerder geïmporteerd.',
  },

  dashboard: {
    title: 'Gelijktijdigheid',
    explanation:
      'Het deel van de teruggeleverde zonnestroom dat in hetzelfde kwartier binnen de Stolp is gebruikt.',
    from: 'Van',
    to: 'Tot en met',
    invalidPeriod: 'De einddatum moet op of na de begindatum liggen.',
    loading: 'Gegevens laden…',
    empty: 'Geen gegevens in deze periode. Importeer meterdata of kies een andere periode.',
    heroLabel: 'Gelijktijdigheid over de periode',
    sharedLabel: 'Lokaal gedeeld',
    toGridLabel: 'Teruggeleverd',
    fromGridLabel: 'Afgenomen',
    savingLabel: 'Bespaard t.o.v. dynamisch contract',
    chartTitle: 'Gelijktijdigheid per dag',
    chartLabel: (from: string, to: string) => `Staafdiagram van de gelijktijdigheid per dag, ${from} tot en met ${to}`,
    noFeedIn: 'geen teruglevering',
    showTable: 'Toon als tabel',
    columns: {
      day: 'Dag',
      simultaneity: 'Gelijktijdigheid',
      shared: 'Gedeeld (kWh)',
      toGrid: 'Teruggeleverd (kWh)',
      fromGrid: 'Afgenomen (kWh)',
    },
  },

  communityForecast: {
    title: 'Voorspelling voor de hele Stolp',
    intro: (time: string) =>
      `De som van de verwachte waarden (P50) van alle deelnemers. Elke dag om ${time} maakt de forecast pipeline de voorspelling voor de volgende dag. Voor een dag met metingen staat de werkelijkheid ernaast.`,
    chooseLabel: 'Welke voorspelling',
    latest: 'Komende voorspelling',
    latestDay: (day: string) => `Komende voorspelling (${day})`,
    otherDay: 'Andere datum',
    none: 'Er zijn nog geen voorspellingen.',
    empty: 'Voor deze dag is er geen voorspelling, of er zijn minder dan 3 deelnemers met een voorspelling.',
    expectedToGrid: 'Verwachte teruglevering',
    expectedFromGrid: 'Verwachte afname',
    expectedSurplus: 'Verwacht overschot',
    expectedSimultaneity: 'Verwachte gelijktijdigheid',
    actual: (value: string) => `werkelijk ${value}`,
    chartTitle: (day: string) => `Per uur, ${day}`,
    chartLabel: (day: string) => `Lijndiagram van de verwachte en werkelijke teruglevering en afname van de hele Stolp per uur op ${day}`,
    series: {
      expectedToGrid: 'Teruglevering verwacht',
      actualToGrid: 'Teruglevering werkelijk',
      expectedFromGrid: 'Afname verwacht',
      actualFromGrid: 'Afname werkelijk',
    },
    showTable: 'Toon als tabel',
    hour: 'Uur',
  },

  history: {
    title: 'Laatste imports',
    empty: 'Nog geen imports.',
    columns: { started: 'Gestart', file: 'Bestand', status: 'Status', rows: 'Rijen', period: 'Periode' },
    status: { running: 'bezig', succeeded: 'geslaagd', failed: 'mislukt' },
  },

  errors: {
    unreachable: 'De Frontend API is niet bereikbaar. Draait de dev container?',
    noDemoAccount: 'Geen demo-account ingesteld: vul VITE_DEMO_EMAIL en VITE_DEMO_PASSWORD in .env.local in.',
    loginFailed: 'Inloggen met het demo-account is mislukt. Controleer VITE_DEMO_EMAIL en VITE_DEMO_PASSWORD.',
    generic: (status: number) => `Er ging iets mis (HTTP ${status}).`,
  },
} as const
