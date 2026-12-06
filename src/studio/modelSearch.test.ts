import { describe, expect, it, vi } from 'vitest'
import type { CatalogueSet, Model } from './api'
import { NONE_HERE, cachedSearchable, catalogueSearchable, clearOnEscape, emptyWords, matches, matching, noneMatch, resultWords, settling } from './modelSearch'

const model = (m: Partial<Model>): Model => ({
  id: 'chat:qwen3', kind: 'chat', name: 'Qwen3 0.6B', engine: 'llama.cpp', available: true, sizeBytes: 1, defaults: {},
  parts: [{ role: 'model', repo: 'Qwen/Qwen3-0.6B-GGUF', file: 'q.gguf', present: true }],
  loaded: false, inUse: false, loading: false, lastUsed: null, loadSeconds: null, stub: false, license: null, ...m,
})

const set = (s: Partial<CatalogueSet>): CatalogueSet => ({
  id: 'yue2', aliases: [], kind: 'song', title: 'YuE2', engine: 'yue2.cpp', license: 'CC BY-NC 4.0: no commercial use', gated: false,
  termsUrl: null, state: 'MISSING', bytesOnDisk: 0, parts: [{ role: 'lm', repo: 'm-a-p/YuE-s1', file: 'y.gguf', state: 'MISSING', bytesOnDisk: 0, size: 1 }],
  downloading: false, progress: null, ...s,
})

const qwen = cachedSearchable(model({}))
const yue = catalogueSearchable(set({}))

describe('matches', () => {
  it('finds a model by its name, engine, kind, repo or licence, whatever the case', () => {
    expect(matches('qwen3', qwen)).toBe(true)
    expect(matches('LLAMA.CPP', qwen)).toBe(true)
    expect(matches('Chat', qwen)).toBe(true)
    expect(matches('qwen/qwen3-0.6b-gguf', qwen)).toBe(true)
    expect(matches('yue2', yue)).toBe(true)
    expect(matches('song', yue)).toBe(true)
    expect(matches('m-a-p', yue)).toBe(true)
    expect(matches('cc by-nc', yue)).toBe(true)
    expect(matches('commercial', yue)).toBe(true)
  })

  it('needs every word typed, each in any of them', () => {
    expect(matches('  qwen   chat ', qwen)).toBe(true)
    expect(matches('llama gguf 0.6b', qwen)).toBe(true)
    expect(matches('qwen image', qwen)).toBe(false)
  })

  it('matches nothing it doesn\'t hold, and everything when nothing is typed', () => {
    expect(matches('flux', qwen)).toBe(false)
    expect(matches('licence', qwen)).toBe(false)
    expect(matches('', qwen)).toBe(true)
    expect(matches('   ', yue)).toBe(true)
  })

  it('reads a file name as no part of a model', () => {
    expect(matches('q.gguf', qwen)).toBe(false)
  })
})

describe('matching', () => {
  it('keeps the rows that match, in their order', () => {
    const rows = [model({ id: 'a', name: 'Qwen3 4B' }), model({ id: 'b', name: 'Flux', kind: 'image', engine: 'stable-diffusion.cpp', parts: [] }), model({ id: 'c' })]
    expect(matching(rows, 'qwen', cachedSearchable).map(m => m.id)).toEqual(['a', 'c'])
    expect(matching(rows, '', cachedSearchable).map(m => m.id)).toEqual(['a', 'b', 'c'])
    expect(matching(rows, 'whisper', cachedSearchable)).toEqual([])
  })
})

describe('emptyWords', () => {
  it('blames the search when the list had rows, and keeps the list\'s own words when it had none', () => {
    expect(emptyWords(3, 'Reading the catalogue…')).toBe(NONE_HERE)
    expect(emptyWords(0, 'Reading the catalogue…')).toBe('Reading the catalogue…')
  })
})

describe('resultWords', () => {
  it('says how many match in each list, and nothing while nothing is typed', () => {
    expect(resultWords('', 3, 4)).toBe('')
    expect(resultWords('qwen', 2, 1)).toBe('3 models match \'qwen\': 2 to get, 1 in the cache.')
    expect(resultWords('qwen ', 0, 1)).toBe('1 model matches \'qwen\': 0 to get, 1 in the cache.')
    expect(resultWords('flux', 0, 0)).toBe(noneMatch('flux'))
    expect(noneMatch(' flux ')).toBe('No models match \'flux\'.')
  })

  it('counts a list not yet read as none', () => {
    expect(resultWords('qwen', null, 2)).toBe('2 models match \'qwen\': 0 to get, 2 in the cache.')
    expect(resultWords('flux', null, 0)).toBe('')
  })
})

describe('clearOnEscape', () => {
  const key = (k: string) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn() })

  it('empties the field on Esc, and keeps the key from going further', () => {
    const clear = vi.fn()
    const esc = key('Escape')
    expect(clearOnEscape(esc, 'qwen', clear)).toBe(true)
    expect(clear).toHaveBeenCalledOnce()
    expect(esc.preventDefault).toHaveBeenCalled()
    expect(esc.stopPropagation).toHaveBeenCalled()
  })

  it('leaves other keys, and an Esc in an empty field, alone', () => {
    const clear = vi.fn()
    const enter = key('Enter'), esc = key('Escape')
    expect(clearOnEscape(enter, 'qwen', clear)).toBe(false)
    expect(clearOnEscape(esc, '', clear)).toBe(false)
    expect(clear).not.toHaveBeenCalled()
    expect(esc.stopPropagation).not.toHaveBeenCalled()
  })

  it('leaves an Esc that cancels an input method\'s composition to the input method', () => {
    const clear = vi.fn()
    const esc = { ...key('Escape'), nativeEvent: { isComposing: true } }
    expect(clearOnEscape(esc, 'qwen', clear)).toBe(false)
    expect(clear).not.toHaveBeenCalled()
    expect(esc.preventDefault).not.toHaveBeenCalled()
  })
})

describe('settling', () => {
  it('hands on only the last value, once typing pauses, and nothing once cancelled', () => {
    vi.useFakeTimers()
    try {
      const take = vi.fn()
      const settle = settling<string>(500, take)
      settle('1 model matches')
      vi.advanceTimersByTime(300)
      settle('2 models match')
      vi.advanceTimersByTime(499)
      expect(take).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(take).toHaveBeenCalledExactlyOnceWith('2 models match')
      settle('3 models match')
      settle.cancel()
      vi.advanceTimersByTime(1000)
      expect(take).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
})
