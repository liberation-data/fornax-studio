import { Button, Table } from '@liberation-data/desk/react'
import { isValidElement } from 'react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BROWSE_WAIT_MS, FinetuneSheet } from './Finetune'
import type { Browsed } from './Finetune'

const { hooks } = vi.hoisted(() => ({
  // React's hooks as the sheet's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<string, (...args: never[]) => unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: string) => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useEffect: own('useEffect'), useRef: own('useRef') }
})

type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
const found = (repo: string) => ({ repo, downloads: 10, likes: 1, gated: false, license: null })

describe('the fine-tune sheet\'s search, as it is typed in', () => {
  let cells: unknown[]
  let cleanups: Record<number, () => void>
  let tree: ReactElement
  let asked: { url: string; signal: AbortSignal; answer: (repos: unknown[]) => void; refuse: (status: number, error: string) => void }[]
  let read: string[]

  const render = () => {
    const effects: (() => void)[] = []
    let at = 0
    hooks.current = {
      useState: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = first
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? (next as (p: unknown) => unknown)(cells[i]) : next }]
      },
      // run again when a dep changes, the last run's cleanup first, as React does
      useEffect: (f: () => (() => void) | void, deps?: unknown[]) => {
        const i = at++
        const key = JSON.stringify(deps ?? null)
        if (cells[i] === key) return
        cells[i] = key
        effects.push(() => { cleanups[i]?.(); const c = f(); if (c) cleanups[i] = c })
      },
      useRef: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = { current: first }
        return cells[i]
      },
    } as never
    tree = FinetuneSheet({ set: { id: 'ltx-2.5-distilled', name: 'LTX-2.5' }, onCancel: () => {}, onRead: repo => { read.push(repo) } })
    hooks.current = null
    effects.forEach(f => f())
  }
  const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise(r => setImmediate(r)); render() } }
  const walk = (n: unknown): Node[] => {
    if (Array.isArray(n)) return n.flatMap(walk)
    if (!isValidElement(n)) return []
    const node = n as unknown as Node
    return [node, ...walk(node.props.children), ...walk(node.props.actions)]
  }
  const field = () => walk(tree).find(n => typeof n.props.onChange === 'function' && 'value' in n.props)!
  const type = async (words: string) => {
    (field().props.onChange as (e: unknown) => void)({ target: { value: words } })
    render()
    await settle()
  }
  const table = () => walk(tree).find(n => n.type === Table)?.props as { rows: { repo: string }[]; selected: string | null; onSelect: (id: string) => void } | undefined
  const readButton = () => walk(tree).find(n => n.type === Button && n.props.children === 'Read its parts')!.props as { disabled: boolean; onClick: () => void }
  const browsed = () => walk(tree).find(n => 'browsed' in n.props)!.props.browsed as Browsed

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('window', globalThis)
    cells = []
    cleanups = {}
    asked = []
    read = []
    vi.stubGlobal('fetch', vi.fn((url: string, init: { signal: AbortSignal }) => new Promise<Response>(resolve => {
      asked.push({
        url, signal: init.signal,
        answer: repos => resolve(new Response(JSON.stringify({ base: 'ltx-2.5-distilled', repos }))),
        refuse: (status, error) => resolve(new Response(JSON.stringify({ error }), { status })),
      })
    })))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('searches once typing pauses, for the last words only', async () => {
    render()
    await type('a')
    await type('an')
    vi.advanceTimersByTime(BROWSE_WAIT_MS - 1)
    await type('anime')
    vi.advanceTimersByTime(BROWSE_WAIT_MS - 1)
    expect(asked).toEqual([])
    vi.advanceTimersByTime(1)
    expect(asked.map(a => a.url)).toEqual(['/api/models/finetune/browse?base=ltx-2.5-distilled&q=anime'])
  })

  it('drops an answer to earlier words, and aborts its search', async () => {
    render()
    await type('ink')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    await type('inky')
    expect(asked[0]!.signal.aborted).toBe(true)
    asked[0]!.answer([found('someone/ink')])
    await settle()
    expect(browsed().state).toBe('reading')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[1]!.answer([found('someone/inky')])
    await settle()
    expect(browsed()).toEqual({ state: 'read', words: 'inky', repos: [found('someone/inky')] })
  })

  it('keeps the last results listed while the next words are searched, and forgets a row chosen there that the answer no longer lists', async () => {
    render()
    await type('ink')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[0]!.answer([found('someone/ink'), found('someone/inky')])
    await settle()
    await type('inky')
    expect(table()!.rows.map(r => r.repo)).toEqual(['someone/ink', 'someone/inky'])
    table()!.onSelect('someone/ink')
    render()
    expect(readButton().disabled).toBe(false)
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[1]!.answer([found('someone/inky')])
    await settle()
    expect(table()!.selected).toBeNull()
    expect(readButton().disabled).toBe(true)
  })

  it('reads the row chosen, or a pasted repo, and says why when the Hub refuses', async () => {
    render()
    await type('ink')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[0]!.answer([found('someone/ink')])
    await settle()
    table()!.onSelect('someone/ink')
    render()
    readButton().onClick()
    await type('https://huggingface.co/other/tune/tree/main')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    expect(asked[1]!.url).toBe('/api/models/finetune/browse?base=ltx-2.5-distilled&q=other%2Ftune')
    asked[1]!.refuse(403, 'Set HF_TOKEN to search')
    await settle()
    expect(browsed()).toEqual({ state: 'failed', why: 'Set HF_TOKEN to search' })
    readButton().onClick()
    expect(read).toEqual(['someone/ink', 'other/tune'])
  })

  it('reads a row opened from the table, and says it is searching, then why the Hub refused', async () => {
    const words = () => {
      const n = walk(tree).find(n => 'browsed' in n.props)!
      return walk((n.type as (p: unknown) => unknown)(n.props))[0]!
    }
    render()
    await type('ink')
    expect(words().props.label).toBe('Searching Hugging Face')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[0]!.answer([found('someone/ink')])
    await settle()
    ;(walk(tree).find(n => n.type === Table)!.props.onActivate as (id: string) => void)('someone/ink')
    expect(read).toEqual(['someone/ink'])
    await type('inky')
    vi.advanceTimersByTime(BROWSE_WAIT_MS)
    asked[1]!.refuse(502, 'Hugging Face did not answer')
    await settle()
    expect(table()).toBeUndefined()
    expect(words().props.role).toBe('alert')
    expect(words().props.children).toEqual(['Studio couldn’t search Hugging Face: ', 'Hugging Face did not answer'])
  })
})
