import { describe, expect, it } from 'vitest'
import type { CommunityForecastBucket, SimultaneityBucket } from '../../api/types'
import { actualTotals, expectedTotals, forecastHours } from './communityForecast'

// 1 April 2026 is summer time: local = UTC + 2
const f = (ts: string, to: number, from: number): CommunityForecastBucket => ({
  ts: `2026-04-01T${ts}:00Z`, to_grid_kwh: to, from_grid_kwh: from,
  surplus_kwh: Math.max(0, to - from), participant_count: 20,
})
const a = (ts: string, to: number, from: number): SimultaneityBucket => ({
  ts: `2026-04-01T${ts}:00Z`, total_to_grid_kwh: to, total_from_grid_kwh: from, shared_kwh: Math.min(to, from),
  simultaneity: null, meter_count: 21, quarter_count: 1,
})

describe('forecastHours', () => {
  it('sums the quarters per hour and puts forecast and actual side by side', () => {
    const hours = forecastHours([f('10:00', 1, 2), f('10:15', 3, 1), f('11:00', 5, 0)], [a('10:30', 2, 2)])
    expect(hours).toEqual([
      { ts: '2026-04-01T10:00:00.000Z', hour: '12:00', expectedToGrid: 4, expectedFromGrid: 3, actualToGrid: 2, actualFromGrid: 2 },
      { ts: '2026-04-01T11:00:00.000Z', hour: '13:00', expectedToGrid: 5, expectedFromGrid: 0, actualToGrid: null, actualFromGrid: null },
    ])
  })
})

describe('totals', () => {
  it('works out surplus and simultaneity per quarter', () => {
    // quarter 1: to 1 from 2 (shared 1), quarter 2: to 3 from 1 (shared 1, surplus 2)
    expect(expectedTotals([f('10:00', 1, 2), f('10:15', 3, 1)]))
      .toEqual({ toGrid: 4, fromGrid: 3, surplus: 2, simultaneity: 0.5 })
    expect(actualTotals([a('10:00', 0, 5)])).toEqual({ toGrid: 0, fromGrid: 5, surplus: 0, simultaneity: null })
    expect(expectedTotals([])).toBeNull()
  })
})
