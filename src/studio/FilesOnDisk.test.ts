import { Alert, Button, Table } from '@liberation-data/desk/react'
import { isValidElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelFilesListing, PullProgress, Removal } from './api'
import { filesNotice, filesTable, progressWords, useModelFiles } from './FilesOnDisk'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { fileRows } from './modelFiles'
import type { StreamEvent } from './sse'

const { hooks } = vi.hoisted(() => ({
  // React's hooks as the view's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<string, (...args: never[]) => unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: string) => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useEffect: own('useEffect'), useCallback: own('useCallback'), useMemo: own('useMemo'), useRef: own('useRef') }
})

type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
const MB = 2 ** 20
const LISTING: ModelFilesListing = {
  onServer: false,
  files: [{ repo: 'o/m', file: 'm-Q4_K_M.gguf', size: 300 * MB, state: 'ready', reason: null }],
  partials: [{ repo: 'o/m', file: 'm-Q8_0.gguf', etag: 'abc', bytesSoFar: 100 * MB, size: 400 * MB, downloading: false, resume: 'o/m:m-Q8_0.gguf' }],
}

describe('the files on disk, as they are used', () => {
  it('reads nothing where the files aren\'t this computer\'s (with a server, or hosted)', () => {
    let read = 0
    const effects: (() => void)[] = []
    hooks.current = { ...Object.fromEntries(['useState', 'useRef'].map(k => [k, (first: unknown) => (k === 'useState' ? [first, () => {}] : { current: first })])),
      useEffect: (f: () => void) => { effects.push(f) }, useCallback: (f: unknown) => f, useMemo: (f: () => unknown) => f() } as never
    useModelFiles({ here: false, onChanged: () => {}, load: () => { read++; return Promise.resolve(LISTING) } })
    hooks.current = null
    effects.forEach(f => f())
    expect(read).toBe(0)
  })

  let cells: unknown[]
  let tree: unknown
  let loads: number
  let listing: ModelFilesListing | null
  let removed: unknown[]
  let changed: number
  let started: { id: string; onEvent: (e: StreamEvent) => void; end: () => void; fail: (e: Error) => void }[]
  let answer: () => Promise<ModelFilesListing | null>
  let refuse: Error | null
  let asked: number
  const downloads: ModelDownloads = {
    ...localDownloads,
    start: (id, onEvent) => new Promise<void>((resolve, reject) => { started.push({ id, onEvent, end: resolve, fail: reject }) }),
  }
  const render = () => {
    const effects: (() => void)[] = []
    let at = 0
    hooks.current = {
      useState: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = first
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? (next as (p: unknown) => unknown)(cells[i]) : next }]
      },
      useEffect: (f: () => void, deps?: unknown[]) => {
        const i = at++
        const key = JSON.stringify(deps?.map(d => (typeof d === 'function' ? 'f' : d)) ?? null)
        if (cells[i] !== key) { cells[i] = key; effects.push(f) }
      },
      useCallback: (f: unknown) => f,
      // kept only with no deps (a `latest`), as React keeps it; the rest are worked out again each time
      useMemo: (f: () => unknown, deps?: unknown[]) => {
        const i = at++
        if (deps?.length !== 0) return f()
        if (!(i in cells)) cells[i] = f()
        return cells[i]
      },
      useRef: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = { current: first }
        return cells[i]
      },
    } as never
    // drawn as the Installed tab draws them: what they say once, and a table of the rows, once they are listed
    const files = useModelFiles({
      asked, onChanged: () => { changed++ }, downloads,
      load: () => { loads++; return answer() },
      remove: what => { removed.push(what); return refuse ? Promise.reject(refuse) : Promise.resolve<Removal>({ bytesFreed: 300 * MB, removed: 1 }) },
    })
    const notice = filesNotice(files)
    tree = files.read || notice ? [notice, files.read && filesTable(files, files.rows, { label: 'Model files', empty: 'None.' })] : null
    hooks.current = null
    effects.forEach(f => f())
  }
  const settle = async () => { for (let i = 0; i < 5; i++) { await Promise.resolve(); render() } }
  const nodes = (n: unknown = tree): Node[] => walk(n)
  const walk = (n: unknown): Node[] => {
    if (Array.isArray(n)) return n.flatMap(c => walk(c))
    if (!isValidElement(n)) return []
    const node = n as unknown as Node
    return [node, ...walk(node.props.children)]
  }
  const table = () => nodes().find(n => n.type === Table)!.props as { rows: ReturnType<typeof fileRows>; columns: { key: string; render: (r: unknown) => unknown }[] }
  const buttonsOf = (row: unknown) => nodes(table().columns.find(c => c.key === 'actions')!.render(row)).filter(n => n.type === Button)
  const says = (start: string) => nodes().some(n => typeof n.props.children === 'string' && (n.props.children as string).startsWith(start))
  const text = (n: unknown): string => Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' ? n : isValidElement(n) ? text((n.props as { children?: unknown }).children) : ''
  const press = (row: unknown, label: string) => (buttonsOf(row).find(b => b.props.children === label)!.props.onClick as () => void)()

  beforeEach(() => {
    cells = []
    loads = 0
    listing = LISTING
    removed = []
    changed = 0
    started = []
    answer = () => Promise.resolve(listing)
    refuse = null
    asked = 0
  })

  it('draws nothing until the files are read, then lists them', async () => {
    render()
    expect(tree).toBeNull()
    await settle()
    expect(table().rows.map(r => r.file)).toEqual(['m-Q4_K_M.gguf', 'm-Q8_0.gguf'])
  })

  it('lists nothing with a server, and draws nothing from a backend older than the view', async () => {
    listing = { ...LISTING, onServer: true }
    render()
    await settle()
    expect(table().rows).toEqual([])
    cells = []
    listing = null
    render()
    await settle()
    expect(tree).toBeNull()
  })

  it('asks before a delete, deletes on yes, says what it freed, and reads the files again', async () => {
    render()
    await settle()
    const [ready] = table().rows
    press(ready, 'Delete')
    render()
    const alert = nodes().find(n => n.type === Alert)!
    expect(alert.props.title).toBe('Delete m-Q4_K_M.gguf?')
    expect(removed).toEqual([])
    const before = loads;
    (alert.props.onConfirm as () => void)()
    await settle()
    expect(removed).toEqual([{ repo: 'o/m', file: 'm-Q4_K_M.gguf' }])
    expect(nodes().some(n => n.type === Alert)).toBe(false)
    expect(nodes().some(n => typeof n.props.children === 'string' && (n.props.children as string).startsWith('Deleted m-Q4_K_M.gguf, freeing'))).toBe(true)
    expect(loads).toBeGreaterThan(before)
    expect(changed).toBe(1)
  })

  it('keeps the file when the person says Keep', async () => {
    render()
    await settle()
    press(table().rows[0], 'Delete')
    render();
    (nodes().find(n => n.type === Alert)!.props.onCancel as () => void)()
    render()
    expect(nodes().some(n => n.type === Alert)).toBe(false)
    expect(removed).toEqual([])
  })

  it('deletes a partial download by its etag', async () => {
    render()
    await settle()
    press(table().rows[1], 'Delete')
    render();
    (nodes().find(n => n.type === Alert)!.props.onConfirm as () => void)()
    await settle()
    expect(removed).toEqual([{ repo: 'o/m', etag: 'abc' }])
  })

  it('resumes a stopped download by the id it resumes with, says its progress, and reads the files again when it ends', async () => {
    render()
    await settle()
    const partial = table().rows[1]!
    expect(buttonsOf(table().rows[0]).map(b => b.props.children)).toEqual(['Delete'])
    expect(buttonsOf(table().rows[0])[0]!.props.intent, 'Delete is destructive (#262)').toBe('destructive')
    press(partial, 'Resume')
    render()
    expect(started.map(s => s.id)).toEqual(['o/m:m-Q8_0.gguf'])
    expect(buttonsOf(partial).every(b => b.props.disabled)).toBe(true)
    started[0]!.onEvent({ event: 'progress', data: { fraction: 0.5 } as PullProgress })
    render()
    expect(progressWords(partial, cells.find(c => c && typeof c === 'object' && 'o/m:m-Q8_0.gguf' in (c as object)) as never)).toBe('50%')
    press(partial, 'Resume')
    expect(started).toHaveLength(1)
    const before = loads
    started[0]!.end()
    await settle()
    expect(loads).toBeGreaterThan(before)
    expect(changed).toBe(1)
  })

  it('says a delete the backend refuses, in its words, and reads the files again', async () => {
    refuse = new Error('o/m:m-Q4_K_M.gguf is loaded: unload it first')
    render()
    await settle()
    press(table().rows[0], 'Delete')
    render();
    (nodes().find(n => n.type === Alert)!.props.onConfirm as () => void)()
    const before = loads
    await settle()
    expect(says("Couldn't delete m-Q4_K_M.gguf: o/m:m-Q4_K_M.gguf is loaded: unload it first")).toBe(true)
    expect(loads).toBeGreaterThan(before)
  })

  it('says a listing that fails, without claiming there are no files', async () => {
    answer = () => Promise.reject(new Error('500 Internal Server Error'))
    render()
    await settle()
    expect(text(tree)).toContain("Studio couldn't list the model files: 500 Internal Server Error")
    expect(nodes().some(n => n.type === Table)).toBe(false)
  })

  it('takes only the latest read: a Refresh answered before an earlier read is not undone by it', async () => {
    let first!: (l: ModelFilesListing) => void
    answer = () => new Promise(resolve => { first = resolve })
    render()
    answer = () => Promise.resolve({ ...LISTING, partials: [] })
    asked = 1
    render()
    await settle()
    first(LISTING)
    await settle()
    expect(table().rows.map(r => r.file)).toEqual(['m-Q4_K_M.gguf'])
  })

  it('drops a delete\'s question once its row has gone or started downloading, rather than acting on it', async () => {
    render()
    await settle()
    press(table().rows[1], 'Delete')
    render()
    expect(nodes().some(n => n.type === Alert)).toBe(true)
    listing = { ...LISTING, partials: [{ ...LISTING.partials[0]!, downloading: true }] }
    asked = 1
    render()
    await settle()
    expect(nodes().some(n => n.type === Alert)).toBe(false)
    expect(removed).toEqual([])
  })

  it('says a resume that fails, from the backend\'s error or the stream breaking', async () => {
    render()
    await settle()
    press(table().rows[1], 'Resume')
    started[0]!.onEvent({ event: 'error', data: { id: 'o/m:m-Q8_0.gguf', reason: 'IO', message: 'the Hub is unreachable' } })
    started[0]!.end()
    await settle()
    expect(says("Couldn't resume o/m:m-Q8_0.gguf: the Hub is unreachable")).toBe(true)
    press(table().rows[1], 'Resume')
    started[1]!.fail(new Error('network error'))
    await settle()
    expect(says("Couldn't resume o/m:m-Q8_0.gguf: network error")).toBe(true)
    expect(buttonsOf(table().rows[1]).every(b => !b.props.disabled)).toBe(true)
  })
})

describe('a resumed download\'s progress', () => {
  const [row] = fileRows({ ...LISTING, files: [] })
  it('says the percentage, resuming before any arrives, and nothing for a row not resuming', () => {
    expect(progressWords(row!, {})).toBeNull()
    expect(progressWords(row!, { 'o/m:m-Q8_0.gguf': null })).toBe('resuming…')
    expect(progressWords(row!, { 'o/m:m-Q8_0.gguf': { fraction: -1 } as PullProgress })).toBe('resuming…')
    expect(progressWords(row!, { 'o/m:m-Q8_0.gguf': { fraction: 0.371 } as PullProgress })).toBe('37%')
  })
})
