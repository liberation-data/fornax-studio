import { describe, expect, it } from 'vitest'
import type { ContextEstimate } from './api'
import { contextOptions } from './ContextSheet'
import { choiceLabel, contextChoices, contextWords, estimateWords, fittingChoice, offersContext, tokensWords } from './contextSizes'

const GB = 2 ** 30
const estimate = (e: Partial<ContextEstimate> & { contextLength: number }): ContextEstimate =>
  ({ memoryBytes: 2 * GB, fits: true, budgetBytes: 24 * GB, availableBytes: 6 * GB, reason: null, ...e })

describe('the sizes a load offers', () => {
  it('are the default, the common sizes under the model\'s window, and its window, smallest first', () => {
    expect(contextChoices({ contextLength: 8192, maxContextLength: 40960 })).toEqual([8192, 32768, 40960])
    expect(contextChoices({ contextLength: 4096, maxContextLength: 262144 })).toEqual([4096, 8192, 32768, 131072, 262144])
  })

  it('offer each size once: a default that is a common size, or the window', () => {
    expect(contextChoices({ contextLength: 32768, maxContextLength: 32768 })).toEqual([8192, 32768])
    expect(contextChoices({ contextLength: 8192, maxContextLength: 131072 })).toEqual([8192, 32768, 131072])
  })

  it('without a known window, are the default and the common sizes, which the server refuses past its window', () => {
    expect(contextChoices({ contextLength: 8192, maxContextLength: null })).toEqual([8192, 32768, 131072])
  })

  it('are offered only for a model that takes a size and says what a load gives it', () => {
    expect(offersContext({ takesContext: true, contextLength: 8192 })).toBe(true)
    expect(offersContext({ takesContext: false, contextLength: 8192 })).toBe(false)
    expect(offersContext({ takesContext: true, contextLength: null })).toBe(false)
    // an older backend says neither
    expect(offersContext({})).toBe(false)
  })
})

describe('a size in words', () => {
  it('is in K, or M, where it is whole, else in tokens', () => {
    expect(tokensWords(8192)).toBe('8K')
    expect(tokensWords(40960)).toBe('40K')
    expect(tokensWords(1 << 20)).toBe('1M')
    expect(tokensWords(40000)).toBe('40,000 tokens')
  })

  it('names the default and the model\'s most in the picker', () => {
    const m = { contextLength: 8192, maxContextLength: 40960 }
    expect(choiceLabel(8192, m)).toBe('8K (default)')
    expect(choiceLabel(32768, m)).toBe('32K')
    expect(choiceLabel(40960, m)).toBe('40K (the model’s most)')
    expect(choiceLabel(40960, { contextLength: 40960, maxContextLength: 40960 })).toBe('40K (default, the model’s most)')
  })

  it('is a loaded model\'s context of its window on its row', () => {
    expect(contextWords({ contextLength: 32768, maxContextLength: 40960 })).toBe('Context 32K of 40K')
    expect(contextWords({ contextLength: 32768, maxContextLength: null })).toBe('Context 32K')
    expect(contextWords({ contextLength: null, maxContextLength: 40960 })).toBeNull()
  })
})

describe('what a size would take', () => {
  it('says the memory it needs and what is free, where it fits', () => {
    expect(estimateWords(estimate({ contextLength: 8192 }))).toEqual({ words: 'About 2.00 GB; 6.00 GB free', disabled: false })
    expect(estimateWords(estimate({ contextLength: 8192, memoryBytes: -1 }))).toEqual({ words: '6.00 GB free', disabled: false })
  })

  it('can\'t be chosen where it won\'t fit, and says why', () => {
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: 12 * GB, fits: false, reason: 'insufficient_memory' })))
      .toEqual({ words: 'Won’t fit: needs about 12.0 GB, 6.00 GB free', disabled: true })
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: -1, fits: false, reason: 'insufficient_memory' })))
      .toEqual({ words: 'Won’t fit: 6.00 GB free', disabled: true })
    expect(estimateWords(estimate({ contextLength: 262144, fits: false, reason: 'context_too_large' })))
      .toEqual({ words: 'Longer than the model was trained for', disabled: true })
  })

  it('says nothing, and holds nothing back, while it isn\'t known', () => {
    expect(estimateWords(undefined)).toEqual({ words: '', disabled: false })
  })
})

describe('the picker\'s options', () => {
  const m = { contextLength: 8192, maxContextLength: 40960 }
  const sizes = contextChoices(m)

  it('are weighing until the estimates come, and any may be chosen meanwhile', () => {
    const options = contextOptions(m, sizes, null, false)
    expect(options.map(o => [o.label, o.description, o.disabled])).toEqual([
      ['8K (default)', 'Weighing…', false], ['32K', 'Weighing…', false], ['40K (the model’s most)', 'Weighing…', false],
    ])
  })

  it('say what each takes, the ones that won\'t fit held back', () => {
    const estimates = new Map([
      [8192, estimate({ contextLength: 8192 })],
      [32768, estimate({ contextLength: 32768, memoryBytes: 4 * GB })],
      [40960, estimate({ contextLength: 40960, memoryBytes: 7 * GB, fits: false, reason: 'insufficient_memory' })],
    ])
    expect(contextOptions(m, sizes, estimates, false).map(o => [o.value, o.disabled])).toEqual([['8192', false], ['32768', false], ['40960', true]])
    expect(contextOptions(m, sizes, estimates, false)[2]?.description).toBe('Won’t fit: needs about 7.00 GB, 6.00 GB free')
  })

  it('say nothing of a size where the estimates couldn\'t be read, and hold none back: the load says', () => {
    expect(contextOptions(m, sizes, null, true).map(o => [o.description, o.disabled])).toEqual([['', false], ['', false], ['', false]])
  })
})

describe('the size chosen, once they are weighed', () => {
  const sizes = [8192, 32768, 40960]
  const weighed = (...fits: boolean[]) => new Map(sizes.map((n, i) => [n, estimate({ contextLength: n, fits: fits[i] ?? true, reason: fits[i] === false ? 'insufficient_memory' : null })]))

  it('stays where it fits, else is the largest smaller size that does, else none', () => {
    expect(fittingChoice(32768, sizes, weighed(true, true, true))).toBe(32768)
    expect(fittingChoice(40960, sizes, weighed(true, true, false))).toBe(32768)
    expect(fittingChoice(32768, sizes, weighed(true, false, false))).toBe(8192)
    expect(fittingChoice(8192, sizes, weighed(false, false, false))).toBeNull()
    expect(fittingChoice(null, sizes, weighed())).toBeNull()
  })
})
