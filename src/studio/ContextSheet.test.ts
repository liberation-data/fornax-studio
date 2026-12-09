import { RadioGroup, Sheet } from '@liberation-data/desk/react'
import type { RadioOption } from '@liberation-data/desk/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContextEstimate, Model } from './api'
import { ContextSheet } from './ContextSheet'
import type { ContextAction } from './ContextSheet'

const { hooks } = vi.hoisted(() => ({
  // React's hooks as the sheet's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useMemo' | 'useEffect', (...args: never[]) => unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useMemo' | 'useEffect') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useMemo: own('useMemo'), useEffect: own('useEffect') }
})

const GB = 2 ** 30
const fit = (contextLength: number, fits = true): ContextEstimate =>
  ({ contextLength, memoryBytes: 2 * GB, fits, budgetBytes: 24 * GB, availableBytes: 6 * GB, reason: fits ? null : 'insufficient_memory' })
const qwen = (extra: Partial<Model> = {}) => ({
  id: 'chat:qwen3', name: 'Qwen3', kind: 'chat', takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra,
}) as Model

describe('the context sheet, as it is used', () => {
  type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
  let cells: unknown[]
  let cleanups: (() => void)[]
  let tree: unknown
  let asked: { id: string; sizes: readonly number[]; signal: AbortSignal; answer: (e: ContextEstimate[]) => void; fail: (e: Error) => void }[]
  let chosen: number[]
  let cancelled: number
  const render = (model: Model = qwen(), action: ContextAction = 'load', above: number | null = null, idle: string | null = null, onServer = false) => {
    const effects: (() => void)[] = []
    let at = 0
    const cell = <T,>(first: () => T) => {
      const i = at++
      if (!(i in cells)) cells[i] = first()
      return i
    }
    hooks.current = {
      useState: (first: unknown) => {
        const i = cell(() => (typeof first === 'function' ? first() : first))
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? next(cells[i]) : next }]
      },
      useMemo: (f: () => unknown, deps: unknown[]) => {
        const i = cell(() => ({ deps, value: f() }))
        const before = cells[i] as { deps: unknown[]; value: unknown }
        if (!deps.every((d, n) => d === before.deps[n])) cells[i] = { deps, value: f() }
        return (cells[i] as { value: unknown }).value
      },
      useEffect: (f: () => (() => void) | undefined, deps: unknown[]) => {
        const i = cell(() => null)
        const before = cells[i] as unknown[] | null
        if (before && deps.every((d, n) => d === before[n])) return
        cells[i] = deps
        effects.push(() => {
          cleanups.splice(0).forEach(c => c())
          const cleanup = f()
          if (cleanup) cleanups.push(cleanup)
        })
      },
    } as never
    tree = ContextSheet({
      model, action, above, idle, onServer, onChoose: n => chosen.push(n), onCancel: () => { cancelled++ },
      estimate: (id, sizes, signal) => new Promise((answer, fail) => asked.push({ id, sizes, signal, answer, fail })),
    })
    hooks.current = null
    effects.forEach(f => f())
    if (effects.length) render(model, action, above, idle, onServer)
  }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const sheet = () => all(tree).find(n => n.type === Sheet)!.props as { onDismiss: () => void; title: string; description: string }
  const radios = () => all(tree).find(n => n.type === RadioGroup)!.props as { options: RadioOption<string>[]; value: string | null; onChange: (v: string) => void }
  const button = (words: string) => all(tree).find(n => n.props.children === words)!.props as { disabled?: boolean; onClick: () => void }
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)) }

  beforeEach(() => {
    cells = []
    cleanups = []
    asked = []
    chosen = []
    cancelled = 0
  })

  it('says on Load how long the model stays loaded unused, unpinned, where the server says; Pin is what keeps it (fornax-studio#140)', () => {
    render(qwen(), 'load', null, '15 idle minutes')
    expect(sheet().description).toBe('The context it is loaded with: the most a conversation with it holds. A longer one takes more memory. '
      + 'It unloads after 15 idle minutes; pin it to keep it loaded.')
    render(qwen(), 'load')
    expect(sheet().description).toBe('The context it is loaded with: the most a conversation with it holds. A longer one takes more memory.')
    render(qwen(), 'pin', null, '15 idle minutes')
    expect(sheet().description).toBe('The context it is pinned with: it is kept loaded with it, and loaded with it again.')
  })

  it('weighs the sizes it offers as it opens, saying so, and starts on the default', () => {
    render()
    expect(asked.map(a => [a.id, a.sizes])).toEqual([['chat:qwen3', [8192, 32768, 40960]]])
    expect(radios().options.map(o => o.description)).toEqual(['Weighing…', 'Weighing…', 'Weighing…'])
    expect(radios().value).toBe('8192')
    expect(button('Load').disabled).toBe(false)
    expect(sheet().title).toBe('Load Qwen3')
  })

  it('asked for one larger than a size that was too small, starts on the smallest above it, and never falls back to that size', async () => {
    render(qwen(), 'load', 8192)
    expect(radios().value).toBe('32768')
    asked[0]!.answer([fit(8192), fit(32768, false), fit(40960, false)])
    await settle()
    render(qwen(), 'load', 8192)
    expect(radios().value).toBeNull()
    expect(button('Load').disabled).toBe(true)
  })

  it('pinning, holds back a size over the server\'s pin cap that a load would fit', async () => {
    render(qwen(), 'pin')
    asked[0]!.answer([
      { ...fit(8192), pinFits: true, pinReason: null, pinCapBytes: 4 * GB, pinnedBytes: 0 },
      { ...fit(32768), memoryBytes: 4.1 * GB, pinFits: false, pinReason: 'pin_cap_exceeded', pinCapBytes: 4 * GB, pinnedBytes: 0 },
      { ...fit(40960), pinFits: false, pinReason: 'pin_cap_exceeded', pinCapBytes: 4 * GB, pinnedBytes: 0 },
    ])
    await settle()
    render(qwen(), 'pin')
    expect(radios().options.map(o => o.disabled)).toEqual([false, true, true])
    expect(radios().options[1]!.description).toBe('Over the pin cap: needs about 4.10\u00a0GB, 4.00\u00a0GB left for pins')
    expect(radios().value).toBe('8192')
  })

  it('says what is left of Studio\'s model budget, or on a server the server\'s, where a size won\'t fit', async () => {
    const tooBig = { ...fit(40960, false), memoryBytes: 7 * GB }
    for (const [onServer, whose, where] of [[false, 'Studio’s', ' (Settings → Memory)'], [true, 'the server’s', '']] as const) {
      cells = []
      asked = []
      render(qwen(), 'load', null, null, onServer)
      asked[0]!.answer([fit(8192), fit(32768), tooBig])
      await settle()
      render(qwen(), 'load', null, null, onServer)
      expect(radios().options[2]!.description).toBe(`Won’t fit: needs about 7.00\u00a0GB, 6.00\u00a0GB left of ${whose} 24.0\u00a0GB model budget${where}`)
    }
  })

  it('holds back a size that won\'t fit, and Load while it is chosen', async () => {
    render()
    asked[0]!.answer([fit(8192), fit(32768), fit(40960, false)])
    await settle()
    render()
    expect(radios().options.map(o => o.disabled)).toEqual([false, false, true])
    radios().onChange('40960')
    render()
    expect(button('Load').disabled).toBe(true)
    radios().onChange('32768')
    render()
    button('Load').onClick()
    expect(chosen).toEqual([32768])
  })

  it('doesn\'t stay on a default the estimate says won\'t fit: the largest smaller size that fits, else none', async () => {
    render(qwen({ contextLength: 40960 }))
    asked[0]!.answer([fit(8192), fit(32768), fit(40960, false)])
    await settle()
    render(qwen({ contextLength: 40960 }))
    expect(radios().value).toBe('32768')
    cells = []
    asked = []
    render()
    asked[0]!.answer([fit(8192, false), fit(32768, false), fit(40960, false)])
    await settle()
    render()
    expect(radios().value).toBeNull()
    expect(button('Load').disabled).toBe(true)
  })

  it('stops weighing when it closes, and drops an answer that comes after', async () => {
    render()
    cleanups.splice(0).forEach(c => c())
    expect(asked[0]!.signal.aborted).toBe(true)
    asked[0]!.answer([fit(8192, false)])
    await settle()
    render()
    expect(radios().options.every(o => !o.disabled)).toBe(true)
  })

  it('weighs again, and loads no size it no longer offers, when the model\'s default moves while it is open', async () => {
    render(qwen({ contextLength: 16384 }))
    render()
    expect(asked[0]!.signal.aborted).toBe(true)
    expect(asked[1]!.sizes).toEqual([8192, 32768, 40960])
    // 16K was chosen, and is offered no more
    expect(button('Load').disabled).toBe(true)
  })

  it('says why it couldn\'t weigh them, and holds none back', async () => {
    render()
    asked[0]!.fail(new Error('502 Bad Gateway'))
    await settle()
    render()
    expect(all(tree).some(n => n.props.role === 'alert')).toBe(true)
    expect(radios().options.map(o => [o.description, o.disabled])).toEqual([['', false], ['', false], ['', false]])
    expect(button('Load').disabled).toBe(false)
  })

  it('pins, and Cancel or Esc chooses nothing', () => {
    render(qwen(), 'pin')
    expect(sheet().title).toBe('Pin Qwen3')
    button('Pin').onClick()
    expect(chosen).toEqual([8192])
    button('Cancel').onClick()
    sheet().onDismiss()
    expect(cancelled).toBe(2)
  })
})
