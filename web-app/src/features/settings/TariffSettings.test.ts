import { describe, expect, it } from 'vitest'
import { parseAmount } from './TariffSettings'

describe('parseAmount', () => {
  it('accepts a comma or a point', () => {
    expect(parseAmount('0,10')).toBe(0.1)
    expect(parseAmount(' 0.165 ')).toBe(0.165)
    expect(parseAmount('0')).toBe(0)
  })

  it('refuses empty, negative, too large and non-numbers', () => {
    for (const text of ['', '-0,1', '2,5', 'tien']) expect(parseAmount(text)).toBeNull()
  })
})
