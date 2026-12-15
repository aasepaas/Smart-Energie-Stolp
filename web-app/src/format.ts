// Formatting and period helpers. Dates in the UI are Dutch local dates; the API works
// with UTC timestamps and [start, end) periods.

const TIME_ZONE = 'Europe/Amsterdam'

const percent = new Intl.NumberFormat('nl-NL', { style: 'percent', maximumFractionDigits: 1 })

export function formatPercent(value: number | null): string {
  return value === null ? '–' : percent.format(value)
}

const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' })

export function formatEuro(value: number): string {
  return euro.format(value)
}

/** kWh for participants: one decimal below 10, whole numbers above. */
export function formatKwhPlain(value: number): string {
  return `${value.toLocaleString('nl-NL', { maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 })} kWh`
}

export function formatKwh(value: number): string {
  const digits = Math.abs(value) < 10 ? 2 : Math.abs(value) < 100 ? 1 : 0
  return `${value.toLocaleString('nl-NL', { maximumFractionDigits: digits })} kWh`
}

export function formatDay(ts: string, withWeekday = false): string {
  return new Date(ts).toLocaleDateString('nl-NL', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    ...(withWeekday ? { weekday: 'short' } : {}),
  })
}

/** HH:mm in Dutch local time. */
export function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString('nl-NL', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
}

/** A number of quarter hours as "45 min", "3 uur", "2 uur 15 min" or "1 dag 4 uur". */
export function formatDuration(quarters: number): string {
  const minutes = quarters * 15
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  const parts = [
    days ? `${days} ${days === 1 ? 'dag' : 'dagen'}` : '',
    hours ? `${hours} uur` : '',
    rest && !days ? `${rest} min` : '',
  ].filter(Boolean)
  return parts.join(' ') || '0 min'
}

/** A period between two moments: "wo 8 apr 10:00 – 13:00", or with both days when it
 * crosses midnight: "wo 8 apr 22:00 – do 9 apr 01:00". */
export function formatTimeRange(start: string, end: string): string {
  const sameDay = localDate(new Date(start)) === localDate(new Date(Date.parse(end) - 1))
  return sameDay
    ? `${formatDay(start, true)} ${formatTime(start)} – ${formatTime(end)}`
    : `${formatDay(start, true)} ${formatTime(start)} – ${formatDay(end, true)} ${formatTime(end)}`
}

/** A yyyy-mm-dd day as "zo 12 apr". */
export function formatDate(day: string, withWeekday = true): string {
  return formatDay(`${day}T12:00:00Z`, withWeekday)
}

export function formatDateTime(ts: string): string {
  return new Date(ts).toLocaleString('nl-NL', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** A period of whole local days, both ends included, as yyyy-mm-dd strings. */
export interface Period {
  from: string
  to: string
}

/** yyyy-mm-dd of a moment in Dutch local time. */
export function localDate(moment: Date): string {
  // sv-SE formats dates as yyyy-mm-dd
  return moment.toLocaleDateString('sv-SE', { timeZone: TIME_ZONE })
}

/** Start and end of a period as UTC instants: [local midnight of from, local midnight after to). */
export function periodRange(period: Period): { start: Date; end: Date } {
  return { start: localMidnight(period.from), end: localMidnight(addDays(period.to, 1)) }
}

/** The whole days covered by an import (period_end is exclusive). */
export function periodOf(start: string, end: string): Period {
  return { from: localDate(new Date(start)), to: localDate(new Date(new Date(end).getTime() - 1)) }
}

export function lastDays(days: number, today = new Date()): Period {
  const to = localDate(today)
  return { from: addDays(to, 1 - days), to }
}

export function isValidPeriod(period: Period): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to)
    && period.from <= period.to
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** The UTC instant of 00:00 Dutch time on a yyyy-mm-dd day (handles summer time). */
function localMidnight(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  const utcMidnight = Date.UTC(y, m - 1, d)
  // Offset of Amsterdam at that moment, e.g. +01:00 in winter and +02:00 in summer
  const offsetText = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcMidnight))
    .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offsetText)
  const offsetMinutes = match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
  return new Date(utcMidnight - offsetMinutes * 60_000)
}
