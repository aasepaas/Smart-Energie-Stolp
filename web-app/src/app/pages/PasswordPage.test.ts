import { describe, expect, it } from 'vitest'
import { texts } from '../../texts'
import { passwordProblem } from './PasswordPage'

describe('passwordProblem', () => {
  it('checks length, repetition and difference', () => {
    const t = texts.passwordPage
    expect(passwordProblem('old password', 'short', 'short')).toBe(t.tooShort)
    expect(passwordProblem('old password', 'a long new password', 'a long new passwrd')).toBe(t.mismatch)
    expect(passwordProblem('the same password', 'the same password', 'the same password')).toBe(t.same)
    expect(passwordProblem('old password', 'a long new password', 'a long new password')).toBeNull()
  })
})
