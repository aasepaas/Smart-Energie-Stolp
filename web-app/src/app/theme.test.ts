import { describe, expect, it } from 'vitest'
import { currentTheme } from './theme'

describe('currentTheme', () => {
  it('uses the stored choice, otherwise the system setting', () => {
    expect(currentTheme('dark', 'light')).toBe('dark')
    expect(currentTheme('light', 'dark')).toBe('light')
    expect(currentTheme(null, 'dark')).toBe('dark')
    expect(currentTheme(null, 'light')).toBe('light')
  })
})
