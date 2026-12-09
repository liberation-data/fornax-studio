import { describe, expect, it } from 'vitest'
import type { MemorySettings } from './api'
import { budgetText, budgetWords, typedBudget } from './MemorySettings'

const GB = 2 ** 30
const REASON = 'the GPU’s share of it (VRAM and GTT), 64.7 GB, within this machine’s 121.5 GB less the 16 GB floor'
const memory = (m: Partial<MemorySettings> = {}): MemorySettings => ({
  budgetBytes: 64 * GB, source: 'machine', savedGb: null, automatic: { bytes: 64 * GB, source: 'machine', reason: REASON }, ...m,
})

describe('the model budget in Settings', () => {
  it('says the budget in force, who chose it, and how Automatic is arrived at', () => {
    expect(budgetWords(memory())).toEqual([
      'Models loaded here may hold up to 64.0 GB of memory now (Automatic).',
      `Automatic is 64.0 GB: ${REASON}.`,
    ])
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: 48 }))[0])
      .toBe('Models loaded here may hold up to 48.0 GB of memory now (set here).')
  })

  it('says what the next start takes where it differs, since the budget applies at the start', () => {
    expect(budgetWords(memory({ savedGb: 96 }))[2]).toBe('From the next start: 96.0 GB.')
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: null }))[2], 'back to Automatic')
      .toBe('From the next start: 64.0 GB (Automatic).')
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: 48 }))).toHaveLength(2)
  })

  it('says the property or environment wins over the one saved here', () => {
    expect(budgetWords(memory({ budgetBytes: 12 * GB, source: 'environment', savedGb: 48 })))
      .toEqual(['Models loaded here may hold up to 12.0 GB of memory now.',
        'FORNAX_STUDIO_BUDGET_GB sets it when Studio starts, and wins over the budget saved here.'])
    expect(budgetWords(memory({ source: 'property' }))[1]).toContain('fornax.studio.budget')
  })

  it('takes a number of GB above 0, or empty for Automatic, and nothing else', () => {
    expect(typedBudget(' 48 ')).toBe(48)
    expect(typedBudget('16.5')).toBe(16.5)
    expect(typedBudget('')).toBeNull()
    expect(typedBudget('  ')).toBeNull()
    for (const bad of ['0', '-4', 'lots', 'Infinity', '1e999']) expect(typedBudget(bad), bad).toBeUndefined()
    expect(budgetText(null)).toBe('')
    expect(budgetText(48)).toBe('48')
  })
})
