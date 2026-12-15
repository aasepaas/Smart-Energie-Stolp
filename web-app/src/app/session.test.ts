import { describe, expect, it } from 'vitest'
import { loadPreview, savePreview } from './session'

describe('admin preview of a participant', () => {
  it('works without sessionStorage (falls back to memory)', () => {
    savePreview('p-1')
    expect(loadPreview()).toBe('p-1')
    savePreview(null)
    expect(loadPreview()).toBeNull()
  })
})
