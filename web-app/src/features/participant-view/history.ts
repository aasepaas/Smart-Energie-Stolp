// Calculations for "Mijn verbruik": a participant's consumption in one day, week, month or
// year, split into solar energy from the neighbours (their share of the shared energy)
// and the rest. Days are Dutch local days as yyyy-mm-dd strings.

import type { ParticipantReading } from '../../api/types'
import { addDays, formatDay, formatTime, type Period } from '../../format'

export type PeriodKind = 'day' | 'week' | 'month' | 'year'
export type Bucket = 'quarter' | 'day' | 'month'

// Bar size per kind of period: a day per quarter hour (as measured), a week and a month
// per day, a year per month
const BUCKET: Record<PeriodKind, Bucket> = { day: 'quarter', week: 'day', month: 'day', year: 'month' }

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split('-').map(Number)
  return [y, m, d]
}

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
}

/** Monday of the week that contains the day. */
export function weekStart(day: string): string {
  const [y, m, d] = parts(day)
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7 // Monday = 0
  return addDays(day, -weekday)
}

/** ISO week number (week 1 contains the first Thursday of the year). */
export function weekNumber(day: string): number {
  const thursday = addDays(weekStart(day), 3)
  const [y] = parts(thursday)
  const first = Date.UTC(y, 0, 1)
  const [ty, tm, td] = parts(thursday)
  return Math.floor((Date.UTC(ty, tm - 1, td) - first) / 86_400_000 / 7) + 1
}

/** The day, week, month or year that contains `anchor`, with the bar size to use. */
export function periodFor(kind: PeriodKind, anchor: string): { period: Period; bucket: Bucket } {
  const [y, m] = parts(anchor)
  const period = {
    day: { from: anchor, to: anchor },
    week: { from: weekStart(anchor), to: addDays(weekStart(anchor), 6) },
    month: { from: iso(y, m, 1), to: iso(y, m + 1, 0) },
    year: { from: iso(y, 1, 1), to: iso(y, 12, 31) },
  }[kind]
  return { period, bucket: BUCKET[kind] }
}

/** The same day of the previous or next day, week, month or year. In a month or year
 * the anchor moves to the first day, so 31 January plus one month is February. */
export function shiftAnchor(kind: PeriodKind, anchor: string, step: -1 | 1): string {
  const [y, m] = parts(anchor)
  if (kind === 'day') return addDays(anchor, step)
  if (kind === 'week') return addDays(anchor, 7 * step)
  if (kind === 'month') return iso(y, m + step, 1)
  return iso(y + step, 1, 1)
}

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september',
  'oktober', 'november', 'december']

/** How the period is named on screen: "vr 10 apr 2026", "week 15, 6 t/m 12 apr 2026", ... */
export function periodName(kind: PeriodKind, anchor: string): string {
  const { period } = periodFor(kind, anchor)
  const [y, m] = parts(anchor)
  const day = (d: string, weekday = false) => formatDay(`${d}T12:00:00Z`, weekday)
  if (kind === 'day') return `${day(anchor, true)} ${y}`
  if (kind === 'week') return `week ${weekNumber(anchor)}, ${day(period.from)} t/m ${day(period.to)} ${parts(period.to)[0]}`
  if (kind === 'month') return `${MONTHS[m - 1]} ${y}`
  return String(y)
}

export interface HistoryBar {
  ts: string
  label: string
  shared: number // solar energy from the neighbours
  elsewhere: number // the rest of the consumption from the grid
  total: number
  feedIn: number
}

const round = (value: number) => Math.round(value * 1000) / 1000

export function historyBars(readings: ParticipantReading[], bucket: Bucket): HistoryBar[] {
  return readings.map((r) => {
    const shared = Math.min(r.shared_kwh ?? 0, r.from_grid_kwh)
    return {
      ts: r.ts,
      label: bucket === 'quarter'
        ? formatTime(r.ts)
        : bucket === 'month'
          ? new Date(r.ts).toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam', month: 'short' })
          : formatDay(r.ts),
      shared: round(shared),
      elsewhere: round(r.from_grid_kwh - shared),
      total: round(r.from_grid_kwh),
      feedIn: round(r.to_grid_kwh),
    }
  })
}

export function historyTotals(bars: HistoryBar[]): { total: number; shared: number; share: number | null; feedIn: number } {
  const total = bars.reduce((sum, b) => sum + b.total, 0)
  const shared = bars.reduce((sum, b) => sum + b.shared, 0)
  return { total: round(total), shared: round(shared), share: total > 0 ? shared / total : null,
    feedIn: round(bars.reduce((sum, b) => sum + b.feedIn, 0)) }
}
