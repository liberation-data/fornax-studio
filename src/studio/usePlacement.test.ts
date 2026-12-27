import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Placement } from './api'
import { REREAD_MS, useChangePlacement } from './usePlacement'

const { hooks, api } = vi.hoisted(() => ({
  // React's hooks as the window's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useEffect', (...args: never[]) => unknown> },
  api: { reads: [] as { resolve(p: Placement): void; reject(e: Error): void }[] },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useEffect') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useEffect: own('useEffect') }
})
vi.mock('./api', () => ({
  loadPlacement: () => new Promise<Placement>((resolve, reject) => api.reads.push({ resolve, reject })),
}))

const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: 'http://127.0.0.1:54154', provided: false, valid: true, problem: null, local: 'off', features: {}, shared: true, ...p,
})

/** Drives the hook as React would: state kept by call order, set during render rendered again, effects run when their deps change. */
describe('useChangePlacement', () => {
  let cells: unknown[]
  let effects: { deps: unknown[]; cleanup?: (() => void) | void }[]
  let change: unknown
  let last: ReturnType<typeof useChangePlacement>
  const render = () => {
    for (let pass = 0; pass < 5; pass++) {
      let at = 0
      let dirty = false
      const due: (() => void)[] = []
      hooks.current = {
        useState: (first: unknown) => {
          const i = at++
          if (!(i in cells)) cells[i] = first
          return [cells[i], (next: unknown) => {
            const value = typeof next === 'function' ? (next as (v: unknown) => unknown)(cells[i]) : next
            if (!Object.is(value, cells[i])) { cells[i] = value; dirty = true }
          }]
        },
        useEffect: (f: () => (() => void) | void, deps: unknown[]) => {
          const i = at++
          const old = effects[i]
          if (!old || deps.some((d, k) => !Object.is(d, old.deps[k]))) {
            due.push(() => { old?.cleanup?.(); effects[i] = { deps, cleanup: f() } })
          }
        },
      } as never
      last = useChangePlacement(change)
      hooks.current = null
      if (dirty) continue
      due.forEach(f => f())
      return
    }
    throw new Error('rendered too often')
  }
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); render() }

  beforeEach(() => {
    vi.useFakeTimers()
    cells = []
    effects = []
    api.reads = []
    change = 1
  })
  afterEach(() => vi.useRealTimers())

  it('is known once the read for the newest change answers; the one before stands, unknown, until then', async () => {
    render()
    expect(last.known).toBe(false)
    const first = placement()
    api.reads[0]!.resolve(first)
    await settle()
    expect(last).toEqual({ placement: first, known: true })
    change = 2
    render()
    expect(last).toEqual({ placement: first, known: false })
    change = 3
    render()
    api.reads[1]!.resolve(placement({ stopped: true }))
    await settle()
    expect(last.known, 'the read for 2, answered after 3 came, is dropped').toBe(false)
    expect(last.placement).toBe(first)
    const third = placement({ stopped: true })
    api.reads[2]!.resolve(third)
    await settle()
    expect(last).toEqual({ placement: third, known: true })
  })

  it('reads again after a read that fails, so Stop and Start don\'t wait for the next change', async () => {
    render()
    api.reads[0]!.reject(new Error('connection refused'))
    await settle()
    expect(last).toEqual({ placement: null, known: false })
    vi.advanceTimersByTime(REREAD_MS)
    expect(api.reads).toHaveLength(2)
    const answered = placement()
    api.reads[1]!.resolve(answered)
    await settle()
    expect(last).toEqual({ placement: answered, known: true })
  })

  it('after a change whose read fails, reads again until it answers', async () => {
    render()
    const first = placement()
    api.reads[0]!.resolve(first)
    await settle()
    change = 2
    render()
    api.reads[1]!.reject(new Error('connection refused'))
    await settle()
    expect(last.known).toBe(false)
    vi.advanceTimersByTime(REREAD_MS)
    const again = placement({ stopped: true })
    api.reads[2]!.resolve(again)
    await settle()
    expect(last).toEqual({ placement: again, known: true })
  })

  it('reads again only every REREAD_MS while the backend can\'t answer, and never once the window has closed', async () => {
    render()
    api.reads[0]!.reject(new Error('connection refused'))
    await settle()
    vi.advanceTimersByTime(REREAD_MS - 1)
    expect(api.reads, 'not before REREAD_MS').toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(api.reads).toHaveLength(2)
    api.reads[1]!.reject(new Error('connection refused'))
    await settle()
    // The window closes with the next read waiting on its timer: React runs every effect's cleanup.
    effects.forEach(e => e.cleanup?.())
    vi.advanceTimersByTime(REREAD_MS * 3)
    expect(api.reads).toHaveLength(2)
  })

  it('makes no read again once the window has moved on to a newer change', async () => {
    render()
    api.reads[0]!.reject(new Error('connection refused'))
    change = 2
    render()
    await settle()
    vi.advanceTimersByTime(REREAD_MS * 3)
    expect(api.reads).toHaveLength(2)
  })
})
