import { describe, expect, it, vi } from 'vitest'
import { failuresOf, inOrder, met, outages, remembered, settleAsks, stillUnderway, underwayOf, useOnServerChange, withAsk } from './state'
import type { Ask } from './state'
import type { Model } from './api'

const { effects, choice } = vi.hoisted(() => ({
  /** React's useEffect as the provider's own, when it is driven: there is no DOM here for React to do it. */
  effects: { current: null as null | ((f: () => void, deps: unknown[]) => void) },
  /** The desktop app's server choice, as useServerChoice gives it; null in a browser. */
  choice: { current: null as { seq: number } | null },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  return { ...react, useEffect: (...args: never[]) => (effects.current ?? react.useEffect!)(...args) }
})
vi.mock('./ServerChoice', () => ({ useServerChoice: () => choice.current }))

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

const ID = 'chat:qwen3-4b'
const ask = (over: Partial<Ask> = {}): Ask => ({ goal: { loaded: true }, failure: null, underway: false, ...over })
const listed = (over: Partial<Model> = {}) => [{ id: ID, loaded: false, loading: false, pinned: false, ...over } as Model]

describe('withAsk', () => {
  it('keeps a model\'s ask until it is taken away, and the same map when nothing changes', () => {
    const none: ReadonlyMap<string, Ask> = new Map()
    const one = withAsk(none, ID, ask({ failure: 'the server (https://fornax.example): no room' }))
    expect([...failuresOf(one)]).toEqual([[ID, 'the server (https://fornax.example): no room']])
    expect(none.size).toBe(0)
    expect(withAsk(one, ID, null).size).toBe(0)
    expect(withAsk(none, ID, null)).toBe(none)
  })
})

describe('met', () => {
  it('reads only what the goal asked', () => {
    expect(met({ loaded: true, pinned: false }, { loaded: true })).toBe(true)
    expect(met({ loaded: true, pinned: false }, { loaded: false })).toBe(false)
    expect(met({ loaded: true, pinned: undefined }, { pinned: false })).toBe(true)
    expect(met({ loaded: true, pinned: true }, { pinned: true })).toBe(true)
  })
})

describe('settleAsks', () => {
  it('keeps a failure while the model isn\'t as it asked, and the same map', () => {
    const asks = withAsk(new Map(), ID, ask({ failure: 'no room' }))
    expect(settleAsks(asks, listed())).toBe(asks)
  })

  it('settles a failure once the model is listed as it asked, or isn\'t listed', () => {
    const asks = withAsk(new Map(), ID, ask({ failure: 'no room' }))
    expect(failuresOf(settleAsks(asks, listed({ loaded: true }))).size).toBe(0)
    expect(settleAsks(asks, []).size).toBe(0)
    const unpin = withAsk(new Map(), ID, ask({ goal: { pinned: false }, failure: 'refused' }))
    expect(settleAsks(unpin, listed({ loaded: true, pinned: true })).size).toBe(1)
    expect(settleAsks(unpin, listed({ loaded: true, pinned: false })).size).toBe(0)
  })

  it('keeps a load under way while it is listed loading, until it is loaded or stops', () => {
    let asks = withAsk(new Map(), ID, ask({ underway: true }))
    expect([...underwayOf(asks)]).toEqual([ID])
    asks = settleAsks(asks, listed({ loading: true }))
    expect(underwayOf(asks).size).toBe(1)
    expect(settleAsks(asks, listed({ loading: true }))).toBe(asks)
    expect(settleAsks(asks, listed()).size).toBe(0)   // not loading, not loaded: the server is done with it, whatever it did
    expect(settleAsks(asks, listed({ loaded: true })).size).toBe(0)
  })

  it('keeps an unload under way while its model is listed loaded and in use, as an unload waits for its requests', () => {
    const asks = withAsk(new Map(), ID, ask({ goal: { loaded: false }, underway: true }))
    expect(settleAsks(asks, listed({ loaded: true, inUse: true }))).toBe(asks)
    expect(settleAsks(asks, listed({ loaded: true, inUse: false })).size).toBe(0)
    expect(settleAsks(asks, listed()).size).toBe(0)
  })

  it('keeps a pin under way while it is listed loading, and an unpin while its model is in use', () => {
    const pin = withAsk(new Map(), ID, ask({ goal: { pinned: true }, underway: true }))
    expect(settleAsks(pin, listed({ loading: true }))).toBe(pin)
    expect(settleAsks(pin, listed({ loaded: true })).size).toBe(0)
    const unpin = withAsk(new Map(), ID, ask({ goal: { pinned: false }, underway: true }))
    expect(settleAsks(unpin, listed({ loaded: true, pinned: true, inUse: true }))).toBe(unpin)
    expect(settleAsks(unpin, listed({ loaded: true, pinned: true, inUse: false })).size).toBe(0)
  })
})

describe('stillUnderway', () => {
  it('reads the backend\'s underway: true, and nothing else', () => {
    expect(stillUnderway({ loadSeconds: null, underway: true })).toBe(true)
    expect(stillUnderway({ unloaded: false, underway: false })).toBe(false)
    expect(stillUnderway({ pinned: true })).toBe(false)
    expect(stillUnderway({ underway: 'true' })).toBe(false)
    expect(stillUnderway(null)).toBe(false)
    expect(stillUnderway(undefined)).toBe(false)
  })
})

describe('useOnServerChange (fornax-studio#359)', () => {
  /** Renders the hook as React would, its effect run when its deps change; answers how often it read. */
  const driven = () => {
    let deps: unknown[] | null = null
    let reads = 0
    const read = () => { reads++ }
    const render = () => {
      effects.current = (f, next) => {
        if (!deps || next.some((d, i) => !Object.is(d, deps![i]))) { deps = next; f() }
      }
      useOnServerChange(read)
      effects.current = null
      return reads
    }
    return render
  }

  it('reads again on each change of the server choice (seq), once each', () => {
    const render = driven()
    choice.current = { seq: 1 }
    expect(render()).toBe(1)
    expect(render()).toBe(1)
    choice.current = { seq: 2 }
    expect(render()).toBe(2)
    choice.current = { seq: 3 }
    expect(render()).toBe(3)
  })

  it('reads nothing more in a browser, where there is no choice', () => {
    const render = driven()
    choice.current = null
    expect(render()).toBe(0)
    expect(render()).toBe(0)
  })
})

describe('inOrder (fornax-studio#359)', () => {
  it('takes no answer from a read older than one already taken: a poll answering after the read a switch made', () => {
    const order = inOrder()
    const poll = order.start()     // the poll, asked before the switch
    const afterSwitch = order.start()
    expect(order.take(afterSwitch)).toBe(true)
    expect(order.take(poll)).toBe(false)
  })

  it('takes each answer that comes in the order asked', () => {
    const order = inOrder()
    const first = order.start()
    expect(order.take(first)).toBe(true)
    const second = order.start()
    expect(order.take(second)).toBe(true)
  })
})
