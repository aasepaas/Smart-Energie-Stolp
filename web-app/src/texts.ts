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
    viewerArea: 'Overzicht',
    community: 'Energiestolp',
    imports: 'Imports',
    participants: 'Deelnemers',
    accounts: 'Accounts',
    settings: 'Instellingen',
    changePassword: 'Wachtwoord wijzigen',
    logout: 'Uitloggen',
  },

  participantNav: {
    navLabel: 'Mijn omgeving',
    tomorrow: 'Morgen',
    usage: 'Mijn verbruik',
    savings: 'Besparing',
    changePassword: 'Wachtwoord wijzigen',
    logout: 'Uitloggen',
    preview: (name: string) => `Je bekijkt het scherm van ${name} als beheerder. Reageren op advies kan alleen de deelnemer zelf.`,
    backToAdmin: 'Terug naar het beheer',
  },

  login: {
    title: 'Inloggen',
    intro: 'Log in met het e-mailadres en wachtwoord van je account.',
    email: 'E-mailadres',
    password: 'Wachtwoord',
    submit: 'Inloggen',
    emailRequired: 'Vul je e-mailadres en wachtwoord in.',
    wrong: 'Dit e-mailadres en wachtwoord horen niet bij elkaar.',
    tooMany: 'Te veel mislukte pogingen. Probeer het over een kwartier opnieuw.',
    forgot: 'Wachtwoord vergeten? Vraag de beheerder om een nieuw tijdelijk wachtwoord.',
  },

  passwordPage: {
    title: 'Wachtwoord wijzigen',
    intro: 'Kies een wachtwoord van minstens 12 tekens. Een zin van een paar woorden is makkelijk te onthouden en moeilijk te raden.',
    temporary: 'Je hebt een tijdelijk wachtwoord gekregen. Kies eerst een eigen wachtwoord.',
    current: 'Huidig wachtwoord',
    new: 'Nieuw wachtwoord',
    repeat: 'Herhaal het nieuwe wachtwoord',
    submit: 'Wachtwoord opslaan',
    tooShort: 'Het nieuwe wachtwoord moet minstens 12 tekens hebben.',
    mismatch: 'De twee nieuwe wachtwoorden zijn niet gelijk.',
    same: 'Het nieuwe wachtwoord moet anders zijn dan het huidige.',
    wrongCurrent: 'Het huidige wachtwoord klopt niet.',
    done: 'Je wachtwoord is gewijzigd.',
    cancel: 'Annuleren',
  },

  roles: {
    participant: 'Deelnemer',
    viewer: 'Meekijker',
    administrator: 'Beheerder',
    superadmin: 'Technisch beheerder',
  },

  accountsPage: {
    title: 'Accounts',
    intro: 'Wie kan inloggen, met welke rol. Een nieuw account krijgt een tijdelijk wachtwoord dat je zelf doorgeeft; bij de eerste keer inloggen kiest de gebruiker een eigen wachtwoord.',
    roleHelp: {
      participant: 'ziet het eigen advies, verbruik en de besparing',
      viewer: 'ziet alleen het overzicht van de Energiestolp (bijvoorbeeld de opdrachtgever)',
      administrator: 'beheert imports, deelnemers, accounts van deelnemers en instellingen',
      superadmin: 'kan alles wat een beheerder kan, en beheert ook beheerdersaccounts',
    },
    newTitle: 'Nieuw account',
    email: 'E-mailadres',
    role: 'Rol',
    participant: 'Deelnemer',
    chooseParticipant: 'Kies een deelnemer',
    tempPassword: 'Tijdelijk wachtwoord',
    generate: 'Nieuw voorstel',
    create: 'Account aanmaken',
    created: (email: string, password: string) =>
      `Account voor ${email} aangemaakt. Geef dit tijdelijke wachtwoord door: ${password}`,
    listTitle: 'Alle accounts',
    columns: { email: 'E-mailadres', role: 'Rol', participant: 'Deelnemer', status: 'Status' },
    mustChange: 'tijdelijk wachtwoord',
    active: 'actief',
    you: '(jij)',
    edit: 'Bewerken',
    close: 'Sluiten',
    save: 'Opslaan',
    saved: 'Opgeslagen.',
    resetPassword: 'Wachtwoord resetten',
    reset: (password: string) => `Nieuw tijdelijk wachtwoord: ${password}. Geef het door; bij de volgende keer inloggen kiest de gebruiker een eigen wachtwoord.`,
    remove: 'Verwijderen',
    confirmDelete: (email: string) => `Account ${email} verwijderen? De deelnemer en zijn gegevens blijven bestaan.`,
    notYours: 'Alleen een technisch beheerder kan dit account wijzigen.',
    ownAccount: 'Dit is je eigen account. Je wachtwoord wijzig je via "Wachtwoord wijzigen" rechtsboven; je rol en e-mailadres past een technisch beheerder aan.',
    participantHasAccount: 'heeft al een account',
  },

  communityPage: {
    title: 'Overzicht Energiestolp',
    intro: 'De gelijktijdigheid en de voorspelling van de hele gemeenschap.',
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
    newName: 'Pseudoniem nieuwe deelnemer',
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
    name: 'Pseudoniem',
    pseudonymHelp: 'Gebruik geen echte naam of adres, maar een pseudoniem (bijvoorbeeld P21). Zo blijft de deelnemer in de app alleen met een pseudoniem herkenbaar.',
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
    notFound: 'Dit account is niet aan een (bestaande) deelnemer gekoppeld. Neem contact op met de beheerder.',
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
    planQuestion: 'Ga je dit doen?',
    accept: 'Ja, ik doe dit',
    reject: 'Nee, liever niet',
    accepted: 'Je hebt laten weten dat je dit gaat doen.',
    rejected: 'Je hebt laten weten dat je dit niet doet.',
    undo: 'Ongedaan maken',
    respondLogin: 'Reageren op een advies kan alleen de deelnemer zelf.',

    sunTitle: 'Wanneer is er morgen zonnestroom over?',
    sunWindow: (from: string, to: string) => `Naar verwachting is er morgen zonnestroom over in de Stolp tussen ${from} en ${to}.`,
    noSun: 'Morgen is er naar verwachting nauwelijks zonnestroom over in de Stolp.',
    sunIntro:
      'De staven laten zien wanneer er zonnestroom over is in de Stolp, de lijn wanneer je zelf stroom gebruikt. Allebei zijn ze geschaald op hun eigen drukste uur, zodat je ze makkelijk naast elkaar legt: verbruik dat je van de pieken van de lijn naar de staven verschuift, komt van je buren. De echte hoeveelheden zie je als je over de grafiek beweegt.',
    surplus: 'Verwachte zonnestroom over',
    adviceWindow: 'Jouw advies',
    ownUse: (kwh: string, from: string, to: string) =>
      `We voorspellen dat je morgen ongeveer ${kwh} stroom van het net gebruikt, het meest tussen ${from} en ${to}.`,
    usage: 'Jouw voorspelde verbruik',
    combinedChartLabel:
      'Diagram met staven voor de verwachte zonnestroom die morgen per uur over is in de Stolp, en een lijn voor jouw voorspelde verbruik per uur',
    noUsage: 'Voor morgen is er nog geen voorspelling van je verbruik.',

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

  importsPage: {
    title: 'Imports',
    intro: 'Meterdata importeren, zien wat er al is geïmporteerd en waar data ontbreekt.',
  },

  history: {
    title: 'Geïmporteerde bestanden',
    empty: 'Nog geen imports.',
    columns: {
      started: 'Datum', file: 'Bestand', status: 'Status', rows: 'Rijen', newMeters: 'Nieuwe meters', period: 'Periode',
    },
    status: { running: 'bezig', succeeded: 'geslaagd', failed: 'mislukt' },
    reason: (message: string) => `Reden: ${message}`,
    noReason: 'Reden onbekend.',
  },

  dataQuality: {
    title: 'Ontbrekende data',
    intro: 'Per meter tussen de eerste en de laatste meting in de gekozen periode.',
    from: 'Van',
    to: 'Tot en met',
    allComplete: (meters: number) => `Alle ${meters} meters zijn compleet in deze periode.`,
    someMissing: (withGaps: number, meters: number, duration: string) =>
      `${withGaps} van de ${meters} meters ${withGaps === 1 ? 'mist' : 'missen'} data, samen ${duration}. Vraag voor ${withGaps === 1 ? 'deze periode' : 'deze periodes'} zo nodig een nieuwe export aan bij de netbeheerder.`,
    noData: 'Er zijn geen metingen in deze periode.',
    gap: (range: string, duration: string) => `${range} (${duration})`,
    showAll: 'Toon alle meters',
    columns: {
      meter: 'Meter', participant: 'Deelnemer', first: 'Eerste meting', last: 'Laatste meting',
      completeness: 'Compleet', missing: 'Ontbreekt',
    },
    unlinked: 'niet gekoppeld',
  },

  errors: {
    unreachable: 'De Frontend API is niet bereikbaar. Draait de dev container?',
    sessionEnded: 'Je sessie is verlopen. Log opnieuw in.',
    generic: (status: number) => `Er ging iets mis (HTTP ${status}).`,
  },
} as const
