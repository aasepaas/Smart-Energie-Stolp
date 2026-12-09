import { describe, expect, it } from 'vitest'
import type { Advice, Appliance, Participant, ParticipantReading } from '../../api/types'
import { participantRows } from './ParticipantTable'

const participant = (id: string): Participant => ({ id, name: id, meter_references: [] })
const reading = (pid: string, fromGrid: number, toGrid: number, shared: number): ParticipantReading => ({
  participant_id: pid, ts: '2026-04-01T00:00:00Z', from_grid_kwh: fromGrid, to_grid_kwh: toGrid,
  shared_kwh: shared, quarter_count: 96,
})
const advice = (pid: string, feedback: Advice['feedback']): Advice => ({
  id: crypto.randomUUID(), participant_id: pid, advice_date: '2026-04-01', rank: 1,
  appliance_category: 'dishwasher', appliance_id: null, appliance_name: null, suggested_start: '2026-04-01T10:00:00Z', suggested_end: '2026-04-01T12:00:00Z',
  impact: 'low', expected_shared_kwh: 1, feedback, measured_effect_kwh: null,
})
const appliance = (pid: string): Appliance => ({
  id: crypto.randomUUID(), participant_id: pid, category: 'washing_machine', name: 'Wasmachine', power_kw: 2,
  earliest_start: '08:00:00', latest_end: '20:00:00', min_run_minutes: 120,
})

describe('participantRows', () => {
  it('sums readings and counts advice per participant', () => {
    const [a, b] = participantRows(
      [participant('a'), participant('b')],
      [appliance('a')],
      [reading('a', 10, 2, 1), reading('a', 10, 0, 3)],
      [advice('a', 'accepted'), advice('a', 'rejected'), advice('a', null)],
    )
    expect(a).toMatchObject({ consumption: 20, feedIn: 2, sharedShare: 0.2, followed: 1, answered: 2 })
    expect(a.appliances).toHaveLength(1)
    expect(b).toMatchObject({ consumption: null, feedIn: null, sharedShare: null, followed: 0, answered: 0 })
  })
})
