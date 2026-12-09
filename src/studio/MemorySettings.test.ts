import { describe, expect, it } from 'vitest'
import type { MemorySettings } from './api'
import { budgetWords, typedBudget } from './MemorySettings'

const GB = 2 ** 30
const memory = (m: Partial<MemorySettings> = {}): MemorySettings =>
  ({ budgetBytes: 24 * GB, source: 'default', savedGb: null, defaultGb: 24, ...m })

describe('the model budget in Settings', () => {
  it('says the budget in force and who chose it', () => {
    expect(budgetWords(memory())).toEqual(['Models loaded here may hold up to 24.0 GB of memory now (the default).'])
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: 48 })))
      .toEqual(['Models loaded here may hold up to 48.0 GB of memory now (set here).'])
  })

  it('says what the next start takes where it differs, since the budget applies at the start', () => {
    expect(budgetWords(memory({ savedGb: 64 }))[1]).toBe('From the next start: 64.0 GB.')
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: null }))[1], 'back to the default')
      .toBe('From the next start: 24.0 GB.')
  })

  it('says the property or environment wins over the one saved here', () => {
    expect(budgetWords(memory({ budgetBytes: 12 * GB, source: 'environment', savedGb: 48 })))
      .toEqual(['Models loaded here may hold up to 12.0 GB of memory now.',
        'FORNAX_STUDIO_BUDGET_GB sets it when Studio starts, and wins over the budget saved here.'])
    expect(budgetWords(memory({ source: 'property' }))[1]).toContain('fornax.studio.budget')
  })

  it('takes a number of GB above 0, and nothing else', () => {
    expect(typedBudget(' 48 ')).toBe(48)
    expect(typedBudget('16.5')).toBe(16.5)
    for (const bad of ['', ' ', '0', '-4', 'lots', 'Infinity', '1e999']) expect(typedBudget(bad), bad).toBeNull()
  })
})
