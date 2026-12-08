import { describe, expect, it } from 'vitest'
import type { Participant } from '../api/types'
import { isAdminEmail, loadAdminSession, participantForEmail, saveAdminSession } from './session'

const participant = (id: string, name: string): Participant => ({ id, name, meter_references: [] })

describe('login e-mail', () => {
  it('sends the administrator to the admin area', () => {
    expect(isAdminEmail('Admin@Example.org', 'admin@example.org')).toBe(true)
    expect(isAdminEmail('beheerder@stolp.nl', '')).toBe(true)
    expect(isAdminEmail('p02@example.org', 'admin@example.org')).toBe(false)
  })

  it('finds the participant of an address', () => {
    const list = [participant('1', 'P01 – family'), participant('2', 'P02 – family, EV')]
    expect(participantForEmail('p02@example.org', list, new Set())?.id).toBe('2')
    expect(participantForEmail('iemand@example.org', list, new Set(['2']))?.id).toBe('2')
    expect(participantForEmail('iemand@example.org', list, new Set())?.id).toBe('1')
  })
})

describe('admin session', () => {
  it('works without sessionStorage (falls back to memory)', () => {
    saveAdminSession(true)
    expect(loadAdminSession()).toBe(true)
    saveAdminSession(false)
    expect(loadAdminSession()).toBe(false)
  })
})
