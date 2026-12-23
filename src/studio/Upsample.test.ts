import { createElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { planPull, upsamplerOf } from './api'
import type { Upsampler } from './api'
import { BeforeDownload } from './BeforeDownload'
import { imageRequest } from './Image'
import { UpsampleField, UpsamplerPull, canUpsample, upsampleWords } from './Upsample'

const { hooks, streams } = vi.hoisted(() => ({
  // React's hooks as the download's own, when it is driven: there is no DOM here for React to do it (as finetuneBrowse.test's).
  hooks: { current: null as null | Record<string, (...args: never[]) => unknown> },
  // the pulls started, each with what hears its events, and its end and failure
  streams: [] as { url: string; body: unknown; signal: AbortSignal; send: (event: string, data: unknown) => void; end: () => void; fail: (e: Error) => void }[],
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: string) => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useEffect: own('useEffect'), useRef: own('useRef') }
})
vi.mock('./sse', async original => ({
  ...await original<object>(),
  postStream: (url: string, body: unknown, onEvent: (e: { event: string; data: unknown }) => void, signal: AbortSignal) =>
    new Promise<void>((end, fail) => streams.push({ url, body, signal, send: (event, data) => onEvent({ event, data }), end, fail })),
}))

const here: Upsampler = {
  onDisk: true, sizeBytes: 10_500_000_000, pull: { id: 'flux3-klein', with: ['pup'] }, command: 'fornax pull flux3-klein --with pup',
  title: 'FLUX 3 Image Klein prompt upsampler', license: 'Apache-2.0',
}
const missing: Upsampler = { ...here, onDisk: false, sizeBytes: null }
const onServer: Upsampler = { ...here, onDisk: null, sizeBytes: null, pull: null }

describe('upsamplerOf (fornax-studio#226)', () => {
  it('reads the preset’s upsampler default, here and with a server', () => {
    expect(upsamplerOf({ width: 1024, upsampler: { ...here } } as never)).toEqual(here)
    expect(upsamplerOf({ upsampler: { onDisk: null, sizeBytes: null, pull: null, command: here.command } } as never))
      .toEqual({ ...onServer, title: null, license: null })
  })

  it('is null for a preset without one, or a default that isn’t one', () => {
    expect(upsamplerOf({ width: 1024 })).toBeNull()
    expect(upsamplerOf(undefined)).toBeNull()
    expect(upsamplerOf({ upsampler: 'yes' } as never)).toBeNull()
    expect(upsamplerOf({ upsampler: { onDisk: true } } as never)).toBeNull()   // no command: not from this backend
  })

  it('offers no pull whose groups aren’t names', () => {
    expect(upsamplerOf({ upsampler: { ...here, pull: { id: 'flux3-klein', with: [7] } } } as never)?.pull).toBeNull()
  })
})

describe('the upsampler checkbox', () => {
  const field = (u: Upsampler, server: string | null, canPull: boolean) => renderToStaticMarkup(createElement(UpsampleField,
    { upsampler: u, checked: true, onChange: () => {}, disabled: false, server, canPull, onPulled: () => {} }))

  it('can be ticked with the upsampler on disk, and offers no download', () => {
    expect(canUpsample(here, null)).toBe(true)
    const html = field(here, null, true)
    expect(html).toContain('Rewrite the prompt first')
    expect(html).toContain(upsampleWords(here, null))
    expect(html).not.toContain('disabled')
    expect(html).not.toContain('Download')
  })

  it('can’t be ticked without it, and offers to download it, or says the command where Studio can’t', () => {
    expect(canUpsample(missing, null)).toBe(false)
    const offered = field(missing, null, true)
    expect(offered).toContain('disabled')
    expect(offered).not.toContain('checked')   // ticked before, but nothing it could do now
    expect(offered).toContain('Download the upsampler…')
    expect(offered).toContain('isn’t downloaded')
    const told = field(missing, null, false)
    expect(told).not.toContain('Download the upsampler')
    expect(told).toContain('It needs the prompt upsampler, which isn’t downloaded. To get it, run <code>fornax pull flux3-klein --with pup</code>.')
    // said as text of its own, not in the disabled checkbox's dimmed words
    expect(upsampleWords(missing, null)).not.toContain('downloaded')
  })

  it('keys the download by its pull, so another model’s upsampler starts unasked and unpulled', () => {
    const pullOf = (u: Upsampler) => ([UpsampleField({ upsampler: u, checked: false, onChange: () => {}, disabled: false, server: null, canPull: true,
      onPulled: () => {} }).props.children].flat().flatMap(c => c?.props?.children ?? c).flat() as { type: unknown; key: string | null }[])
      .find(c => c?.type === UpsamplerPull)?.key
    expect(pullOf(missing)).toBe('flux3-klein pup')
    expect(pullOf({ ...missing, pull: { id: 'other-image', with: ['pup'] } })).toBe('other-image pup')
  })

  it('leaves it to the server, which needs its own copy', () => {
    expect(canUpsample(onServer, 'http://127.0.0.1:8080')).toBe(true)
    const html = field(onServer, 'http://127.0.0.1:8080', false)
    expect(html).not.toContain('disabled')
    expect(html).toContain('http://127.0.0.1:8080 rewrites it with its own copy of the prompt upsampler, which it needs downloaded there: fornax pull flux3-klein --with pup.')
    expect(html).not.toContain('Download')
  })
})

describe('the request', () => {
  const form = { prompt: ' a fox ', width: 768, height: 768, steps: 4, cfg: 1, seed: '' }

  it('asks for upsampling only when it is wanted, as an older backend never sees it', () => {
    expect(imageRequest('image:flux3-klein', { ...form, upsample: true })).toMatchObject({ prompt: 'a fox', upsample: true })
    expect(imageRequest('image:flux3-klein', { ...form, upsample: false })).not.toHaveProperty('upsample')
    expect(imageRequest('image:flux3-klein', form)).not.toHaveProperty('upsample')
  })

  afterEach(() => vi.unstubAllGlobals())

  it('plans the set with its groups, and a plain set as before', async () => {
    const bodies: unknown[] = []
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ bytesToDownload: 1, freeBytes: 2, bytesTotal: 1 }))
    })
    await planPull('flux3-klein', ['pup'])
    await planPull('flux3-klein')
    expect(bodies).toEqual([{ id: 'flux3-klein', with: ['pup'] }, { id: 'flux3-klein' }])
  })
})

describe('the upsampler’s download, from its sheet to on disk', () => {
  type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
  let cells: unknown[]
  let cleanups: Record<number, () => void>
  let tree: unknown
  let pulled: number
  let planned: { status: number; body: unknown }
  let asked: unknown[]
  let upsampler: Upsampler

  const render = () => {
    const effects: (() => void)[] = []
    let at = 0
    hooks.current = {
      useState: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = first
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? (next as (p: unknown) => unknown)(cells[i]) : next }]
      },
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
    tree = UpsamplerPull({ upsampler, pull: { id: 'flux3-klein', with: ['pup'] }, disabled: false, onPulled })
    hooks.current = null
    effects.forEach(f => f())
  }
  const onPulled = () => { pulled++ }
  const settle = async () => { for (let i = 0; i < 3; i++) { await new Promise(r => setImmediate(r)); render() } }
  const walk = (n: unknown): Node[] => Array.isArray(n) ? n.flatMap(walk)
    : isValidElement(n) ? [n as unknown as Node, ...walk((n as unknown as Node).props.children)] : []
  const sheet = () => walk(tree).find(n => n.type === BeforeDownload)?.props as
    { asking: { plan: unknown; failure: { message: string } | null; set: { title: string; license: string | null } }; onCancel: () => void; onGet: () => void } | undefined
  const words = () => walk(tree).map(n => [n.props.children].flat().filter(c => typeof c === 'string').join('')).join(' ')
  const button = () => walk(tree).find(n => n.props.children === 'Download the upsampler…')?.props as { onClick: () => void } | undefined
  const ask = async () => { button()!.onClick(); render(); await settle() }
  const download = async () => { await ask(); sheet()!.onGet(); render() }

  beforeEach(() => {
    cells = []
    cleanups = {}
    pulled = 0
    asked = []
    upsampler = missing
    streams.length = 0
    planned = { status: 200, body: { bytesToDownload: 10_500_000_000, freeBytes: 50_000_000_000, bytesTotal: 10_500_000_000 } }
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      asked.push(JSON.parse(init.body))
      return new Response(JSON.stringify(planned.body), { status: planned.status })
    })
    render()
  })
  afterEach(() => { vi.unstubAllGlobals(); hooks.current = null })

  it('asks for the group’s plan, and shows Get models’ sheet with its size and licence', async () => {
    expect(sheet()).toBeUndefined()
    await ask()
    expect(asked).toEqual([{ id: 'flux3-klein', with: ['pup'] }])
    expect(sheet()!.asking).toMatchObject({ plan: planned.body, failure: null, set: { title: here.title, license: 'Apache-2.0' } })
  })

  it('says why when the plan is refused, and a reply after Cancel opens nothing', async () => {
    planned = { status: 500, body: { message: 'The Hub is down.' } }
    await ask()
    expect(sheet()!.asking.failure?.message).toBe('The Hub is down.')
    sheet()!.onCancel()
    render()
    button()!.onClick()
    render()
    sheet()!.onCancel()
    render()
    await settle()
    expect(sheet()).toBeUndefined()
  })

  it('pulls the group, says its progress, and has the models listed again once, when it is done', async () => {
    await download()
    expect(sheet()).toBeUndefined()
    expect(streams.map(s => [s.url, s.body])).toEqual([['/api/models/pull', { id: 'flux3-klein', with: ['pup'] }]])
    expect(words()).toContain('Starting the download…')
    streams[0]!.send('progress', { id: 'flux3-klein', role: 'pup', file: 'pup.gguf', index: 0, count: 3, phase: 'CHECKING',
      bytesDone: 0, bytesTotal: 1, setBytesDone: 0, setBytesTotal: 1, bytesPerSecond: 0, etaSeconds: null, fraction: 0 })
    render()
    expect(words()).toContain('Checking pup.gguf…')
    expect(button()).toBeUndefined()
    streams[0]!.send('done', {})
    streams[0]!.end()
    render()
    await settle()
    expect(words()).toContain('Downloaded.')
    expect(pulled).toBe(1)
  })

  it('says why a pull failed, or ended without done, and offers it again', async () => {
    await download()
    streams[0]!.send('error', { id: 'flux3-klein', reason: 'IO', message: 'No space left.' })
    render()
    expect(words()).toContain('Couldn’t download it: No space left.')
    expect(button()).toBeDefined()
    await download()
    streams[1]!.end()
    await settle()
    expect(words()).toContain('the connection ended before it said it was done')
    expect(pulled).toBe(0)
  })

  it('offers it again, with no failure, when the download is cancelled from Get models', async () => {
    await download()
    streams[0]!.send('cancelled', { id: 'flux3-klein' })
    streams[0]!.end()
    await settle()
    expect(words()).not.toContain('Couldn’t download it')
    expect(button()).toBeDefined()
    expect(pulled).toBe(0)
  })

  it('says why when the backend can’t be reached, for the plan or the pull', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed') })
    await ask()
    expect(sheet()!.asking.failure?.message).toBe('fetch failed')
    sheet()!.onGet()
    render()
    streams[0]!.fail(new TypeError('network error'))
    await settle()
    expect(words()).toContain('Couldn’t download it: network error')
  })

  it('names an untitled group in the sheet’s title', async () => {
    upsampler = { ...missing, title: null }
    render()
    await ask()
    expect(sheet()!.asking.set.title).toBe('the prompt upsampler')
  })

  it('stops watching when the form goes, and says nothing after', async () => {
    await download()
    Object.values(cleanups).forEach(c => c())
    expect(streams[0]!.signal.aborted).toBe(true)
    streams[0]!.fail(new DOMException('aborted', 'AbortError'))
    await settle()
    expect(words()).not.toContain('Couldn’t download it')
  })
})
