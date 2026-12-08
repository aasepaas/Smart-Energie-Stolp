import { describe, expect, it } from 'vitest'
import { suggestedName } from './ApplianceEditor'

describe('suggestedName', () => {
  it('numbers a second appliance of the same kind', () => {
    expect(suggestedName('washing_machine', [])).toBe('Wasmachine')
    expect(suggestedName('washing_machine', ['Wasmachine'])).toBe('Wasmachine 2')
    expect(suggestedName('washing_machine', ['wasmachine', 'Wasmachine 2'])).toBe('Wasmachine 3')
  })

  it('leaves the name of a custom appliance to the administrator', () => {
    expect(suggestedName('other', ['Zwembadpomp'])).toBe('')
  })
})
