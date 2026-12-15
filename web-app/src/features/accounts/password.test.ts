import { describe, expect, it } from 'vitest'
import { temporaryPassword } from './password'

describe('temporaryPassword', () => {
  it('has three groups of four readable characters (14 with dashes, long enough)', () => {
    const password = temporaryPassword()
    expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
    expect(password).not.toMatch(/[lo01]/)
    expect(password.length).toBeGreaterThanOrEqual(12)
  })

  it('uses the random source', () => {
    expect(temporaryPassword((n) => new Uint32Array(n))).toBe('aaaa-aaaa-aaaa')
  })
})
