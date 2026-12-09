import { describe, expect, it } from 'vitest'
import type { Advice, CommunityForecastBucket, Forecast } from '../../api/types'
import {
  adviceLabel, adviceSaving, expectedUse, followStats, shortName, sunAndUsage, sunWindow, surplusPerHour, usagePerHour,
} from './summary'

// 1 April 2026 is summer time: local = UTC + 2
const hourly = (utcHour: number, surplus: number): CommunityForecastBucket => ({
  ts: `2026-04-01T${String(utcHour).padStart(2, '0')}:00:00Z`, to_grid_kwh: surplus + 10, from_grid_kwh: 10,
  surplus_kwh: surplus, participant_count: 20,
})

describe('expected surplus and sun window', () => {
  it('finds the hours with a noticeable expected surplus', () => {
    const hours = surplusPerHour([hourly(6, 0), hourly(8, 2), hourly(10, 30), hourly(12, 20), hourly(15, 0)])
    expect(hours.map((h) => h.surplus)).toEqual([0, 2, 30, 20, 0])
    expect(hours[0].hour).toBe('08:00')
    expect(sunWindow(hours)).toEqual({ from: '12:00', to: '15:00' }) // 2 kWh is below 10 % of the peak
  })

  it('has no window without surplus', () => {
    expect(sunWindow(surplusPerHour([hourly(10, 0)]))).toBeNull()
  })
})

describe('sunAndUsage', () => {
  it('scales surplus and usage each to their own busiest hour and merges them per hour', () => {
    const sun = surplusPerHour([hourly(10, 10), hourly(11, 40)])
    const use = [
      { ts: '2026-04-01T11:00:00.000Z', hour: '13:00', kwh: 0.2 },
      { ts: '2026-04-01T18:00:00.000Z', hour: '20:00', kwh: 0.8 },
    ]
    expect(sunAndUsage(sun, use)).toEqual([
      { ts: '2026-04-01T10:00:00.000Z', hour: '12:00', surplus: 10, usage: null, surplusShare: 0.25, usageShare: null },
      { ts: '2026-04-01T11:00:00.000Z', hour: '13:00', surplus: 40, usage: 0.2, surplusShare: 1, usageShare: 0.25 },
      { ts: '2026-04-01T18:00:00.000Z', hour: '20:00', surplus: null, usage: 0.8, surplusShare: null, usageShare: 1 },
    ])
  })
})

describe('expectedUse', () => {
  it('sums P50 and finds the busiest three hours', () => {
    const forecasts = Array.from({ length: 96 }, (_, i): Forecast => ({
      participant_id: 'p', ts: new Date(Date.UTC(2026, 3, 1, -2) + i * 900_000).toISOString(), run_date: '2026-03-31',
      to_grid_p10: null, to_grid_p50: null, to_grid_p90: null, from_grid_p10: null,
      from_grid_p50: i >= 72 && i < 84 ? 1 : 0.1, from_grid_p90: null, model_version: 'x',
    }))
    expect(expectedUse(forecasts)).toEqual({ kwh: 20.4, from: '18:00', to: '21:00' })
    expect(expectedUse([])).toBeNull()
  })
})

const advice = (feedback: Advice['feedback'], effect: number | null): Advice => ({
  id: crypto.randomUUID(), participant_id: 'p', advice_date: '2026-04-01', rank: 1,
  appliance_category: 'washing_machine', appliance_id: 'w1', appliance_name: 'Wasmachine',
  suggested_start: '2026-04-01T10:00:00Z',
  suggested_end: '2026-04-01T10:30:00Z', impact: 'medium', expected_shared_kwh: 2, feedback,
  measured_effect_kwh: effect,
})

describe('usagePerHour', () => {
  it('sums the expected quarter consumption per hour', () => {
    const quarter = (minute: number, p50: number | null): Forecast => ({
      participant_id: 'p', ts: `2026-04-01T18:${String(minute).padStart(2, '0')}:00Z`, run_date: '2026-03-31',
      to_grid_p10: null, to_grid_p50: null, to_grid_p90: null, from_grid_p10: null, from_grid_p50: p50,
      from_grid_p90: null, model_version: 'x',
    })
    expect(usagePerHour([quarter(0, 0.2), quarter(15, 0.3), quarter(30, null), quarter(45, 0.1)]))
      .toEqual([{ ts: '2026-04-01T18:00:00.000Z', hour: '20:00', kwh: 0.6 }])
  })
})

describe('adviceSaving', () => {
  it('prices the expected energy at the average window price plus surcharge minus the Stolp tariff', () => {
    const prices = [
      { ts: '2026-04-01T10:00:00Z', price_eur_per_kwh: 0.02 },
      { ts: '2026-04-01T10:15:00Z', price_eur_per_kwh: 0.04 },
      { ts: '2026-04-01T10:30:00Z', price_eur_per_kwh: 0.5 }, // outside the window
    ]
    const tariffs = { stolp_eur_per_kwh: 0.1, dynamic_surcharge_eur_per_kwh: 0.16 }
    expect(adviceSaving(advice(null, null), prices, tariffs)).toBeCloseTo(2 * (0.03 + 0.06))
    expect(adviceSaving(advice(null, null), [], tariffs)).toBeNull()
  })
})

describe('adviceLabel', () => {
  it('shows the name only when it says more than the kind', () => {
    const base = advice(null, null)
    expect(adviceLabel(base, 'Wasmachine')).toBeNull()
    expect(adviceLabel({ ...base, appliance_name: 'Wasmachine boven' }, 'Wasmachine')).toBe('Wasmachine boven')
    expect(adviceLabel({ ...base, appliance_category: 'other', appliance_name: 'Zwembadpomp' }, 'Overig'))
      .toBe('Zwembadpomp')
    expect(adviceLabel({ ...base, appliance_name: null }, 'Wasmachine')).toBeNull()
  })
})

describe('followStats and shortName', () => {
  it('counts followed advice and the measured effect', () => {
    expect(followStats([advice('accepted', 1.5), advice('rejected', 0.1), advice(null, null)]))
      .toEqual({ total: 3, followed: 1, measuredKwh: 1.6 })
  })

  it('keeps the code of a seed name', () => {
    expect(shortName('P02 – family, EV and heat pump')).toBe('P02')
    expect(shortName('Familie Jansen')).toBe('Familie Jansen')
  })
})
