import { describe, expect, it } from 'vitest'
import { outages, remembered, withFailure } from './state'

const storage = (items: Record<string, string>) => ({ getItem: (key: string) => items[key] ?? null })

describe('remembered', () => {
  it('reads the models chosen', () => {
    expect(remembered(storage({ 'fornax-studio.chosen': '{"chat":"a"}' }))).toEqual({ chat: 'a' })
  })
  it('keeps the models chosen before the rename until the app saves its own', () => {
    expect(remembered(storage({ 'kiln-studio.chosen': '{"chat":"old"}' }))).toEqual({ chat: 'old' })
    expect(remembered(storage({ 'kiln-studio.chosen': '{"chat":"old"}', 'fornax-studio.chosen': '{"chat":"new"}' }))).toEqual({ chat: 'new' })
  })
  it('is empty with nothing chosen, or what is kept is not JSON', () => {
    expect(remembered(storage({}))).toEqual({})
    expect(remembered(storage({ 'fornax-studio.chosen': '{' }))).toEqual({})
  })
})

describe('the backend not answering', () => {
  it('is said at once when it has never answered', () => {
    expect(outages().failed('HTTP 502')).toBe('HTTP 502')
  })
  it('is not said for one request that fails between answers, as when a laptop wakes', () => {
    const o = outages()
    o.answered()
    expect(o.failed('Failed to fetch')).toBeNull()
    o.answered()
    expect(o.failed('Failed to fetch')).toBeNull()
    expect(o.failed('HTTP 502')).toBe('HTTP 502')
    expect(o.failed('HTTP 502')).toBe('HTTP 502')
    o.answered()
    expect(o.failed('HTTP 502')).toBeNull()
  })
  it('goes on being said while it is still starting', () => {
    const o = outages()
    for (let i = 0; i < 3; i++) expect(o.failed('HTTP 502')).toBe('HTTP 502')
  })
})

describe('withFailure', () => {
  it('keeps a model\'s failure until it is taken away, and the same map when nothing changes', () => {
    const none: ReadonlyMap<string, string> = new Map()
    const one = withFailure(none, 'chat:qwen3-4b', 'the server (https://fornax.example): no room')
    expect([...one]).toEqual([['chat:qwen3-4b', 'the server (https://fornax.example): no room']])
    expect(none.size).toBe(0)
    expect(withFailure(one, 'chat:qwen3-4b', null).size).toBe(0)
    expect(withFailure(none, 'chat:qwen3-4b', null)).toBe(none)
  })
})
