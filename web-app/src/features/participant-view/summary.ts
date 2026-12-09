// Calculations for the participant screen, kept apart from the components so they can
// be tested. Everything here turns API data into plain statements for a participant.

import type { Advice, CommunityForecastBucket, EnergyPrice, Forecast } from '../../api/types'
import { formatTime } from '../../format'

/** The forecast pipeline runs every day at this time (after the day-ahead prices for
 * tomorrow are published) and makes the forecast and advice for the next day. */
export const FORECAST_TIME = '16:00'

export interface HourSurplus {
  ts: string
  hour: string // HH:mm, local time
  surplus: number // expected kWh that the community feeds in but does not use itself
}

/** Expected solar surplus of the community per hour. */
export function surplusPerHour(rows: CommunityForecastBucket[]): HourSurplus[] {
  return rows.map((row) => ({ ts: row.ts, hour: formatTime(row.ts), surplus: Math.max(0, row.surplus_kwh) }))
}

/** First and last hour with a noticeable surplus, as local times (end = end of the last hour). */
export function sunWindow(hours: HourSurplus[]): { from: string; to: string } | null {
  const peak = Math.max(0, ...hours.map((h) => h.surplus))
  const sunny = hours.filter((h) => h.surplus > 0 && h.surplus >= peak * 0.1)
  if (peak <= 0 || sunny.length === 0) return null
  const last = new Date(Date.parse(sunny[sunny.length - 1].ts) + 3_600_000).toISOString()
  return { from: sunny[0].hour, to: formatTime(last) }
}

export interface HourUsage {
  ts: string
  hour: string // HH:mm, local time
  kwh: number // expected consumption from the grid (P50) in this hour
}

/** The participant's expected consumption from the grid per hour (sum of the quarter P50). */
export function usagePerHour(forecasts: Forecast[]): HourUsage[] {
  const hours = new Map<number, number>()
  for (const f of forecasts) {
    const start = Math.floor(Date.parse(f.ts) / 3_600_000) * 3_600_000
    hours.set(start, (hours.get(start) ?? 0) + (f.from_grid_p50 ?? 0))
  }
  return [...hours.entries()].sort(([a], [b]) => a - b).map(([start, kwh]) => {
    const ts = new Date(start).toISOString()
    return { ts, hour: formatTime(ts), kwh: Math.round(kwh * 1000) / 1000 }
  })
}

export interface SunUsagePoint {
  ts: string
  hour: string
  surplus: number | null // expected solar surplus of the Stolp (kWh)
  usage: number | null // the participant's predicted consumption (kWh)
  surplusShare: number | null // surplus as a share of its busiest hour (0..1)
  usageShare: number | null // usage as a share of its busiest hour (0..1)
}

/** Surplus and own usage per hour on one chart. They differ a lot in size (the whole
 * Stolp against one household), so each is scaled to its own busiest hour: the chart
 * compares shapes; the tooltip shows the real amounts. */
export function sunAndUsage(sun: HourSurplus[], usage: HourUsage[]): SunUsagePoint[] {
  const maxSun = Math.max(0, ...sun.map((h) => h.surplus))
  const maxUse = Math.max(0, ...usage.map((h) => h.kwh))
  const points = new Map<string, SunUsagePoint>()
  const point = (ts: string, hour: string): SunUsagePoint => {
    const key = new Date(ts).toISOString()
    let p = points.get(key)
    if (!p) {
      p = { ts: key, hour, surplus: null, usage: null, surplusShare: null, usageShare: null }
      points.set(key, p)
    }
    return p
  }
  for (const h of sun) {
    const p = point(h.ts, h.hour)
    p.surplus = h.surplus
    p.surplusShare = maxSun > 0 ? h.surplus / maxSun : 0
  }
  for (const h of usage) {
    const p = point(h.ts, h.hour)
    p.usage = h.kwh
    p.usageShare = maxUse > 0 ? h.kwh / maxUse : 0
  }
  return [...points.values()].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
}

/** What to show for an advice: the action, and the appliance's own name when that says
 * more than the kind (a custom appliance, or one of several of the same kind). */
export function adviceLabel(advice: Advice, kindLabel: string): string | null {
  const name = advice.appliance_name?.trim()
  if (!name) return null
  return advice.appliance_category === 'other' || name.toLowerCase() !== kindLabel.toLowerCase() ? name : null
}

/** Expected consumption from the grid (P50) and the three hours in which most of it falls. */
export function expectedUse(forecasts: Forecast[]): { kwh: number; from: string; to: string } | null {
  const quarters = [...forecasts].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
  const values = quarters.map((f) => f.from_grid_p50 ?? 0)
  const total = values.reduce((sum, v) => sum + v, 0)
  if (quarters.length === 0 || total <= 0) return null
  const width = Math.min(12, quarters.length) // three hours
  let best = 0
  let bestSum = -1
  for (let i = 0; i + width <= values.length; i++) {
    const sum = values.slice(i, i + width).reduce((s, v) => s + v, 0)
    if (sum > bestSum) [best, bestSum] = [i, sum]
  }
  const end = new Date(Date.parse(quarters[best + width - 1].ts) + 900_000).toISOString()
  return { kwh: round(total), from: formatTime(quarters[best].ts), to: formatTime(end) }
}

export interface Tariffs {
  stolp_eur_per_kwh: number
  dynamic_surcharge_eur_per_kwh: number
}

/** What following an advice saves: the expected shared energy, priced at the average
 * dynamic price in the window plus surcharge, minus the Stolp tariff. */
export function adviceSaving(advice: Advice, prices: EnergyPrice[], tariffs: Tariffs): number | null {
  const [start, end] = [Date.parse(advice.suggested_start), Date.parse(advice.suggested_end)]
  const inWindow = prices.filter((p) => Date.parse(p.ts) >= start && Date.parse(p.ts) < end)
  if (inWindow.length === 0) return null
  const average = inWindow.reduce((sum, p) => sum + p.price_eur_per_kwh, 0) / inWindow.length
  const perKwh = average + tariffs.dynamic_surcharge_eur_per_kwh - tariffs.stolp_eur_per_kwh
  return Math.max(0, round(advice.expected_shared_kwh * perKwh))
}

/** How many advice there were, how many were followed and their measured effect. */
export function followStats(advice: Advice[]): { total: number; followed: number; measuredKwh: number } {
  return {
    total: advice.length,
    followed: advice.filter((a) => a.feedback === 'accepted').length,
    measuredKwh: round(advice.reduce((sum, a) => sum + (a.measured_effect_kwh ?? 0), 0)),
  }
}

/** The short name of a participant: "P02 – family, EV" becomes "P02". */
export function shortName(name: string): string {
  return name.split(' – ')[0].trim() || name
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}
