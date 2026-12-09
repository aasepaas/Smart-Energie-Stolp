// Calculations for the community forecast section: expected values (sum of all
// participants' P50) next to the measured values of the same day, when those exist.

import type { CommunityForecastBucket, SimultaneityBucket } from '../../api/types'
import { formatTime } from '../../format'

export interface ForecastHour {
  ts: string
  hour: string // HH:mm, local time
  expectedToGrid: number | null
  expectedFromGrid: number | null
  actualToGrid: number | null
  actualFromGrid: number | null
}

export interface Totals {
  toGrid: number
  fromGrid: number
  surplus: number // feed-in not used within the community, summed per quarter
  simultaneity: number | null // shared / feed-in
}

const round = (value: number) => Math.round(value * 1000) / 1000
const hourOf = (ts: string) => Math.floor(Date.parse(ts) / 3_600_000) * 3_600_000

/** Quarter values of forecast and actual, summed per hour and merged on the hour. */
export function forecastHours(forecast: CommunityForecastBucket[], actual: SimultaneityBucket[]): ForecastHour[] {
  const hours = new Map<number, ForecastHour>()
  const get = (key: number): ForecastHour => {
    let hour = hours.get(key)
    if (!hour) {
      const ts = new Date(key).toISOString()
      hour = { ts, hour: formatTime(ts), expectedToGrid: null, expectedFromGrid: null, actualToGrid: null, actualFromGrid: null }
      hours.set(key, hour)
    }
    return hour
  }
  for (const f of forecast) {
    const h = get(hourOf(f.ts))
    h.expectedToGrid = round((h.expectedToGrid ?? 0) + f.to_grid_kwh)
    h.expectedFromGrid = round((h.expectedFromGrid ?? 0) + f.from_grid_kwh)
  }
  for (const a of actual) {
    const h = get(hourOf(a.ts))
    h.actualToGrid = round((h.actualToGrid ?? 0) + a.total_to_grid_kwh)
    h.actualFromGrid = round((h.actualFromGrid ?? 0) + a.total_from_grid_kwh)
  }
  return [...hours.entries()].sort(([a], [b]) => a - b).map(([, hour]) => hour)
}

/** Totals of the expected quarters; shared energy is min(feed-in, consumption) per quarter. */
export function expectedTotals(forecast: CommunityForecastBucket[]): Totals | null {
  if (forecast.length === 0) return null
  return totals(forecast.map((f) => [f.to_grid_kwh, f.from_grid_kwh]))
}

/** Totals of the measured quarters of the same day. */
export function actualTotals(actual: SimultaneityBucket[]): Totals | null {
  if (actual.length === 0) return null
  return totals(actual.map((a) => [a.total_to_grid_kwh, a.total_from_grid_kwh]))
}

function totals(quarters: [number, number][]): Totals {
  let toGrid = 0
  let fromGrid = 0
  let surplus = 0
  let shared = 0
  for (const [to, from] of quarters) {
    toGrid += to
    fromGrid += from
    surplus += Math.max(0, to - from)
    shared += Math.min(to, from)
  }
  return {
    toGrid: round(toGrid),
    fromGrid: round(fromGrid),
    surplus: round(surplus),
    simultaneity: toGrid > 0 ? Math.round((shared / toGrid) * 10_000) / 10_000 : null,
  }
}
