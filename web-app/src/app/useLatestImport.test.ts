import { describe, expect, it } from 'vitest'
import type { ImportRecord } from '../api/types'
import { latestPeriod, periodFromDays } from './useLatestImport'

const record = (status: ImportRecord['status'], start: string | null, end: string | null): ImportRecord => ({
  id: crypto.randomUUID(), file_name: 'a.csv', status, period_start: start, period_end: end,
  row_count: 1, new_meter_count: 0, error_message: null, started_at: '2026-11-17T10:00:00Z',
})

describe('latestPeriod', () => {
  it('uses the most recent successful import', () => {
    const records = [
      record('failed', null, null),
      record('succeeded', '2026-03-15T23:00:00Z', '2026-04-12T22:00:00Z'),
      record('succeeded', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
    ]
    expect(latestPeriod(records)).toEqual({ from: '2026-03-16', to: '2026-04-12' })
  })

  it('falls back to the last 28 days', () => {
    const period = latestPeriod([])
    expect(period.from < period.to).toBe(true)
  })
})

describe('periodFromDays', () => {
  it('ends on the last day with community data', () => {
    const day = (ts: string) => ({ ts, total_to_grid_kwh: 1, total_from_grid_kwh: 1, shared_kwh: 1,
      simultaneity: 1, meter_count: 1, quarter_count: 96 })
    expect(periodFromDays([day('2026-03-15T23:00:00Z'), day('2026-04-11T22:00:00Z')]))
      .toEqual({ from: '2026-03-16', to: '2026-04-12' })
  })
})
