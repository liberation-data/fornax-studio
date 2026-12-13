import { describe, expect, it, vi } from 'vitest'
import type { DeskHostLogs, DeskLogBatch } from '@liberation-data/desk'
import { SERVER_LOG, firstLog, hostFeed } from './hostedLogs'
import { EMPTY, MOST, added, asText, earlier, sourceName } from './logLines'

const line = (n: number, text = `line ${n}`) => ({ n, time: null, level: 'info' as const, source: 'Server', text })

function host(over: Partial<DeskHostLogs> = {}): DeskHostLogs {
  return {
    sources: async () => [],
    start: async () => null,
    stop: () => {},
    older: async () => null,
    onLines: () => () => {},
    ...over,
  }
}

describe('the host’s logs (fornax-studio#266)', () => {
  it('opens on the Fornax4j server’s log, else the first, else none', () => {
    expect(firstLog([{ id: 'me', name: 'Me' }, { id: SERVER_LOG, name: 'Fornax4j server' }])).toBe(SERVER_LOG)
    expect(firstLog([{ id: 'me', name: 'Me' }, { id: 'worlds-desktop', name: 'Embabel Worlds' }])).toBe('me')
    expect(firstLog([])).toBeNull()
  })

  it('asks the host for the chosen log only, and stops it', async () => {
    const start = vi.fn(async () => ({ lines: [line(7)], older: 120 }))
    const stop = vi.fn()
    const feed = hostFeed(host({ start, stop }), 'me')
    expect(await feed.start()).toEqual({ lines: [line(7)], older: 120, backend: null })
    feed.stop()
    expect(start).toHaveBeenCalledWith('me')
    expect(stop).toHaveBeenCalledWith('me')
    expect(feed.open).toBeUndefined()
    expect(feed.onBackend).toBeUndefined()
  })

  it('answers null when the host does', async () => {
    const feed = hostFeed(host(), SERVER_LOG)
    expect(await feed.start()).toBeNull()
    expect(await feed.older(5)).toBeNull()
  })

  it('pages back from where the host says, and a last page leaves nothing earlier', async () => {
    const older = vi.fn(async (_: string, before: number) => (before === 120 ? { lines: [line(1), line(2)], older: 40 } : { lines: [line(0)], older: null }))
    const feed = hostFeed(host({ older }), SERVER_LOG)
    const first = await feed.older(120)
    expect(older).toHaveBeenCalledWith(SERVER_LOG, 120)
    const held = earlier({ ...EMPTY, lines: [line(7)], older: 120 }, first!)
    expect(held.older).toBe(40)
    expect(held.lines.map(l => l.text)).toEqual(['line 1', 'line 2', 'line 7'])
    const last = earlier(held, (await feed.older(40))!)
    expect(last.older).toBe(0)
  })

  it('passes live batches on, with what the host dropped', () => {
    let send: ((b: DeskLogBatch) => void) | undefined
    const onLines = vi.fn((_: string, l: (b: DeskLogBatch) => void) => { send = l; return () => {} })
    const got: DeskLogBatch[] = []
    hostFeed(host({ onLines }), SERVER_LOG).onLines(b => got.push(b))
    send?.({ lines: [line(8)], dropped: 3 })
    expect(onLines.mock.calls[0]?.[0]).toBe(SERVER_LOG)
    expect(added(EMPTY, got[0]!, false)).toMatchObject({ dropped: 3, lines: [line(8)] })
  })

  it('shows a host’s source in its own word, and Studio’s own by name', () => {
    expect(sourceName('Server')).toBe('Server')
    expect(sourceName('Spring')).toBe('Spring')
    expect(sourceName('backend')).toBe('Backend')
    expect(sourceName('toString')).toBe('toString')
    expect(asText([{ ...line(1, 'up'), time: '2026-12-14T00:00:00Z', source: 'Me' }])).toBe('2026-12-14T00:00:00Z INFO [Me] up')
  })
})

describe('a host’s log past the lines held (fornax-studio#266)', () => {
  it('leaves nothing earlier once lines have gone, as its lines have no place to read back from', () => {
    const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => line(from + i))
    const h = added({ ...EMPTY, lines: many(1, MOST), older: 120 }, { lines: many(MOST + 1, 10), dropped: 0 }, false)
    expect(h.lines[0]?.n).toBe(11)
    expect(h.older).toBeNull()
    expect(added({ ...EMPTY, lines: many(1, 2), older: 120 }, { lines: many(3, 1), dropped: 0 }, false).older).toBe(120)
  })
})

describe('Studio’s own lines past the lines held', () => {
  it('read back from the first one kept that has a place in the file, as follow() does', () => {
    const own = (n: number, at?: number) => ({ n, time: null, level: 'info' as const, source: 'studio', text: `l${n}`, ...(at === undefined ? {} : { at }) })
    const full = { ...EMPTY, lines: Array.from({ length: 5000 }, (_, i) => own(i, i * 10)), older: 0 }
    const next = added(full, { lines: [own(5000), own(5001)], dropped: 0 }, false)
    expect(next.lines[0]?.n).toBe(2)
    expect(next.older).toBe(20)
    const unplaced = added({ ...full, lines: [own(0), ...full.lines.slice(1)] }, { lines: [own(5000)], dropped: 0 }, false)
    expect(unplaced.older).toBe(10)
  })
})
