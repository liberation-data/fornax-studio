import { describe, expect, it } from 'vitest'
import type { ContextEstimate } from './api'
import { contextOptions } from './ContextSheet'
import { choiceLabel, contextChoices, contextWords, estimateWords, fittingChoice, largerChoice, offersContext, tokensWords, tooLongWords, weighedFor } from './contextSizes'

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
  it('says the memory it needs and what is left of the model budget, where it fits', () => {
    expect(estimateWords(estimate({ contextLength: 8192 })))
      .toEqual({ words: 'About 2.00\u00a0GB; 6.00\u00a0GB left of the 24.0\u00a0GB model budget', disabled: false })
    expect(estimateWords(estimate({ contextLength: 8192, memoryBytes: -1 })).words).toBe('6.00\u00a0GB left of the 24.0\u00a0GB model budget')
  })

  it('can\'t be chosen where it won\'t fit, and says why: the budget, not the memory free', () => {
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: 12 * GB, fits: false, reason: 'insufficient_memory' })))
      .toEqual({ words: 'Won’t fit: needs about 12.0\u00a0GB, 6.00\u00a0GB left of Studio’s 24.0\u00a0GB model budget (Settings → Memory)', disabled: true })
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: -1, fits: false, reason: 'insufficient_memory' })))
      .toEqual({ words: 'Won’t fit: 6.00\u00a0GB left of Studio’s 24.0\u00a0GB model budget (Settings → Memory)', disabled: true })
    expect(estimateWords(estimate({ contextLength: 262144, fits: false, reason: 'context_too_large' })))
      .toEqual({ words: 'Longer than the model was trained for', disabled: true })
  })

  it('says a size over the whole budget is over it, whatever is loaded', () => {
    const big = estimate({ contextLength: 32768, memoryBytes: 29.1 * GB, fits: false, reason: 'insufficient_memory', availableBytes: 24 * GB })
    expect(estimateWords(big).words).toBe('Won’t fit: needs about 29.1\u00a0GB, over Studio’s 24.0\u00a0GB model budget (Settings → Memory)')
    expect(estimateWords(big, true).words).toBe('Won’t fit: needs about 29.1\u00a0GB, over the server’s 24.0\u00a0GB model budget')
  })

  it('says a size within what is left of the budget is held back by the machine\'s memory, not the budget', () => {
    expect(estimateWords(estimate({ contextLength: 32768, memoryBytes: 5 * GB, fits: false, reason: 'insufficient_memory' })).words)
      .toBe('Won’t fit: needs about 5.00\u00a0GB, within Studio’s 24.0\u00a0GB model budget, but the machine hasn’t the memory free')
    expect(estimateWords(estimate({ contextLength: 32768, memoryBytes: 24 * GB, fits: false, reason: 'insufficient_memory', availableBytes: 24 * GB }), true).words)
      .toBe('Won’t fit: needs about 24.0\u00a0GB, within the server’s 24.0\u00a0GB model budget, but the machine hasn’t the memory free')
  })

  it('never says a size needs what it is held to, where the two round alike', () => {
    expect(estimateWords(estimate({ contextLength: 32768, memoryBytes: 24.01 * GB, fits: false, reason: 'insufficient_memory', availableBytes: 20 * GB })).words)
      .toBe('Won’t fit: needs just over Studio’s 24.0\u00a0GB model budget (Settings → Memory)')
    expect(estimateWords(estimate({ contextLength: 32768, memoryBytes: 6.001 * GB, fits: false, reason: 'insufficient_memory' })).words)
      .toBe('Won’t fit: needs just over the 6.00\u00a0GB left of Studio’s 24.0\u00a0GB model budget (Settings → Memory)')
  })

  it('names the server\'s budget on a server, and no figure where the budget isn\'t said', () => {
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: 12 * GB, fits: false, reason: 'insufficient_memory' }), true).words)
      .toBe('Won’t fit: needs about 12.0\u00a0GB, 6.00\u00a0GB left of the server’s 24.0\u00a0GB model budget')
    expect(estimateWords(estimate({ contextLength: 8192, budgetBytes: 0 })).words).toBe('About 2.00\u00a0GB; 6.00\u00a0GB left of the model budget')
    expect(estimateWords(estimate({ contextLength: 131072, memoryBytes: 12 * GB, fits: false, reason: 'insufficient_memory', budgetBytes: 0 })).words)
      .toBe('Won’t fit: needs about 12.0\u00a0GB, 6.00\u00a0GB left of Studio’s model budget (Settings → Memory)')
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
    expect(contextOptions(m, sizes, estimates, false)[2]?.description).toBe('Won’t fit: needs about 7.00\u00a0GB, 6.00\u00a0GB left of Studio’s 24.0\u00a0GB model budget (Settings → Memory)')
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

describe('a prompt longer than the context', () => {
  it('is said with the size the model has, and what to do: a larger context where it offers one, else less', () => {
    expect(tooLongWords('Qwen3', 8192, true)).toBe('Too long for Qwen3’s 8K context. Load it with a larger context in Models.')
    expect(tooLongWords('Qwen3', 40960, false)).toBe('Too long for Qwen3’s 40K context. Clear the conversation, or send less.')
    expect(tooLongWords('Qwen3', null, false)).toBe('Too long for Qwen3’s context. Clear the conversation, or send less.')
  })

  it('asks for the smallest size above the one that was too small, and none past the largest', () => {
    expect(largerChoice([8192, 32768, 40960], 8192)).toBe(32768)
    expect(largerChoice([8192, 32768, 40960], 20000)).toBe(32768)
    expect(largerChoice([8192, 32768, 40960], 40960)).toBeNull()
    expect(largerChoice([8192, 32768, 40960], null)).toBeNull()
  })
})

describe('a pin, weighed', () => {
  const capped = estimate({ contextLength: 32768, memoryBytes: 4.1 * GB, fits: true, pinFits: false, pinReason: 'pin_cap_exceeded', pinCapBytes: 4 * GB, pinnedBytes: 0 })
  it('is weighed by whether a pin would be let in, where the estimate says so; a load by whether a load would', () => {
    expect(weighedFor(capped, 'pin')).toMatchObject({ fits: false, reason: 'pin_cap_exceeded' })
    expect(weighedFor(capped, 'load')).toBe(capped)
    const older = estimate({ contextLength: 32768 })
    expect(weighedFor(older, 'pin')).toBe(older)
    const unknown = estimate({ contextLength: 32768, fits: true, pinFits: null, pinReason: null })
    expect(weighedFor(unknown, 'pin')).toBe(unknown)
    expect(weighedFor(estimate({ contextLength: 8192, pinFits: true, pinReason: null }), 'pin')).toMatchObject({ fits: true, reason: null })
  })

  it('says a size over the pin cap, with what it needs and what is left for pins', () => {
    expect(estimateWords(weighedFor(capped, 'pin'))).toEqual({ words: 'Over the pin cap: needs about 4.10\u00a0GB, 4.00\u00a0GB left for pins', disabled: true })
    const held = { ...capped, pinnedBytes: 3 * GB }
    expect(estimateWords(weighedFor(held, 'pin')).words).toBe('Over the pin cap: needs about 4.10\u00a0GB, 1.00\u00a0GB left for pins')
    expect(estimateWords(weighedFor({ ...capped, pinnedBytes: 5 * GB }, 'pin')).words).toBe('Over the pin cap: needs about 4.10\u00a0GB, 0\u00a0B left for pins')
  })

  it('says a size is over the pin cap where the server doesn\'t say the cap, not that it won\'t fit in the memory free', () => {
    const uncapped = { ...capped, availableBytes: 8 * GB, pinCapBytes: undefined, pinnedBytes: undefined }
    expect(estimateWords(weighedFor(uncapped, 'pin'))).toEqual({ words: 'Over the pin cap: needs about 4.10\u00a0GB', disabled: true })
    expect(estimateWords(weighedFor({ ...capped, memoryBytes: -1 }, 'pin')).words).toBe('Over the pin cap: 4.00\u00a0GB left for pins')
    expect(estimateWords(weighedFor({ ...uncapped, memoryBytes: -1 }, 'pin')).words).toBe('Over the pin cap')
  })
})
