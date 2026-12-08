import { describe, expect, it } from 'vitest'
import type { ParticipantReading } from '../../api/types'
import { historyBars, historyTotals, periodFor, periodName, shiftAnchor, weekNumber, weekStart } from './history'

const reading = (ts: string, fromGrid: number, shared: number | null, toGrid = 0): ParticipantReading => ({
  participant_id: 'p', ts, from_grid_kwh: fromGrid, to_grid_kwh: toGrid, shared_kwh: shared, quarter_count: 96,
})

describe('periods', () => {
  it('finds the day, week (Monday to Sunday), month and year of a date', () => {
    // 10 April 2026 is a Friday
    expect(periodFor('day', '2026-04-10')).toEqual({ period: { from: '2026-04-10', to: '2026-04-10' }, bucket: 'quarter' })
    expect(periodFor('week', '2026-04-10')).toEqual({ period: { from: '2026-04-06', to: '2026-04-12' }, bucket: 'day' })
    expect(periodFor('month', '2026-02-10').period).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodFor('year', '2026-04-10')).toEqual({ period: { from: '2026-01-01', to: '2026-12-31' }, bucket: 'month' })
  })

  it('handles a Sunday and a week across the turn of the year', () => {
    expect(weekStart('2026-04-12')).toBe('2026-04-06')
    expect(weekStart('2026-01-01')).toBe('2025-12-29')
    expect(weekNumber('2026-04-10')).toBe(15)
    expect(weekNumber('2026-01-01')).toBe(1)
    expect(weekNumber('2027-01-01')).toBe(53) // 2026 has 53 weeks
  })

  it('moves to the previous or next period', () => {
    expect(shiftAnchor('day', '2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftAnchor('week', '2026-04-10', 1)).toBe('2026-04-17')
    expect(shiftAnchor('month', '2026-01-31', 1)).toBe('2026-02-01')
    expect(shiftAnchor('month', '2026-01-15', -1)).toBe('2025-12-01')
    expect(shiftAnchor('year', '2026-04-10', -1)).toBe('2025-01-01')
  })

  it('names the period in Dutch', () => {
    expect(periodName('day', '2026-04-10')).toBe('vr 10 apr 2026')
    expect(periodName('week', '2026-04-10')).toBe('week 15, 6 apr t/m 12 apr 2026')
    expect(periodName('month', '2026-04-10')).toBe('april 2026')
    expect(periodName('year', '2026-04-10')).toBe('2026')
  })
})

describe('historyBars and totals', () => {
  it('splits consumption into energy from the neighbours and the rest', () => {
    const bars = historyBars([reading('2026-03-31T22:00:00Z', 10, 3, 2), reading('2026-04-01T22:00:00Z', 5, null)], 'day')
    expect(bars.map((b) => [b.label, b.shared, b.elsewhere, b.total, b.feedIn])).toEqual([
      ['1 apr', 3, 7, 10, 2],
      ['2 apr', 0, 5, 5, 0],
    ])
    expect(historyTotals(bars)).toEqual({ total: 15, shared: 3, share: 0.2, feedIn: 2 })
  })

  it('labels quarters and months', () => {
    expect(historyBars([reading('2026-04-01T10:15:00Z', 1, 0)], 'quarter')[0].label).toBe('12:15')
    expect(historyBars([reading('2026-03-31T22:00:00Z', 1, 0)], 'month')[0].label).toBe('apr')
  })
})
