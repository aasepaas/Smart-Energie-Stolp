import { describe, expect, it } from 'vitest'
import { assignableRoles, canManage, homeFor, isAdmin } from './roles'

describe('roles', () => {
  it('sends each role to its own area', () => {
    expect(homeFor('participant')).toBe('/deelnemer/morgen')
    expect(homeFor('administrator')).toBe('/beheer/stolp')
    expect(homeFor('viewer')).toBe('/beheer/stolp')
  })

  it('lets an administrator manage participants and viewers, a superadmin everyone', () => {
    expect(assignableRoles('administrator')).toEqual(['participant', 'viewer'])
    expect(canManage('administrator', 'superadmin')).toBe(false)
    expect(canManage('superadmin', 'administrator')).toBe(true)
    expect(assignableRoles('participant')).toEqual([])
    expect(isAdmin('superadmin') && !isAdmin('viewer')).toBe(true)
  })
})
