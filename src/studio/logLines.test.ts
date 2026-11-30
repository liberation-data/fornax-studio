import { describe, expect, it } from 'vitest'
import { EMPTY, MOST, added, asText, backendProblem, behind, blocks, clock, earlier, resumed, shown, scrollKey } from './logLines'
import type { Held, Level, Line, Source } from './logLines'

const line = (n: number, text = `l${n}`, level: Level = 'info', source: Source = 'backend'): Line => ({ n, time: '2026-11-29T01:02:03.000Z', level, source, text })
const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => line(from + i))
const live = (lines: Line[], dropped = 0) => ({ lines, dropped })

describe('lines that come live', () => {
  it('go on the end, once, and no more are held than the bound', () => {
    let h = added(EMPTY, live(many(1, 3)), false)
    h = added(h, live(many(2, 3)), false)
    expect(h.lines.map(l => l.n)).toEqual([1, 2, 3, 4])
    h = added(h, live(many(5, MOST + 500), 7), false)
    expect(h.lines.length).toBe(MOST)
    expect(h.lines.at(-1)?.n).toBe(MOST + 504)
    expect(h.dropped).toBe(7)
  })
  it('wait while paused, bounded, and are shown when it goes on', () => {
    let h = added(EMPTY, live(many(1, 2)), false)
    const before = h.lines
    h = added(h, live(many(3, 2)), true)
    expect(h.lines).toBe(before)
    expect(h.waiting.map(l => l.n)).toEqual([3, 4])
    expect(added(h, live(many(5, 9000)), true).waiting.length).toBe(5000)
    expect(resumed(h)).toMatchObject({ waiting: [], lines: [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }] })
    expect(added(h, live(many(5, 1)), false).lines.map(l => l.n)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('earlier lines', () => {
  const entry = (text: string) => ({ time: null, level: 'info' as const, source: 'studio' as const, text })
  it('go before, with numbers of their own, page after page', () => {
    let h: Held = { ...EMPTY, lines: many(10, 2), older: 500 }
    h = earlier(h, { entries: [entry('c'), entry('d')], start: 200 })
    h = earlier(h, { entries: [entry('a'), entry('b')], start: 0 })
    expect(h.lines.map(l => l.text)).toEqual(['a', 'b', 'c', 'd', 'l10', 'l11'])
    expect(h.lines.map(l => l.n)).toEqual([-4, -3, -2, -1, 10, 11])
    expect(h.older).toBe(0)
  })
  it('take the place of the newest at the bound, which then are read again to go on live', () => {
    const h = earlier({ ...EMPTY, lines: many(1, MOST), older: 500 }, { entries: Array.from({ length: 100 }, () => entry('x')), start: 1 })
    expect(h.lines.length).toBe(MOST)
    expect(behind(h, MOST)).toBe(true)
    expect(behind({ ...EMPTY, lines: many(1, 3) }, 3)).toBe(false)
  })
  it('have the newest read again though more came since: what waits does not follow on from what is held', () => {
    let h = earlier({ ...EMPTY, lines: many(1, MOST), older: 500 }, { entries: Array.from({ length: 100 }, () => entry('x')), start: 1 })
    h = added(h, live(many(MOST + 1, 1)), true)
    expect(behind(h, MOST + 1)).toBe(true)
    expect(behind(added({ ...EMPTY, lines: many(1, 3) }, live(many(4, 2)), true), 5)).toBe(false)
  })
  it('go on from the first line held, when lines before it have gone', () => {
    const at = (from: number, count: number) => many(from, count).map(l => ({ ...l, at: l.n * 10 }))
    const h = added({ ...EMPTY, lines: at(1, MOST), older: 10 }, live(at(MOST + 1, 1000)), false)
    expect(h.lines[0]?.n).toBe(1001)
    expect(h.older).toBe(10010)
    expect(added({ ...EMPTY, lines: at(1, 2), older: 0 }, live(at(3, 1)), false).older).toBe(0)
  })
  it('are added once, when a page is asked for twice before it comes', () => {
    const h: Held = { ...EMPTY, lines: many(10, 1), older: 500 }
    const page = { entries: [entry('a')], start: 200 }
    const once = earlier(h, page, 500)
    expect(once.lines.length).toBe(2)
    expect(earlier(once, page, 500)).toBe(once)
  })
})

describe('the filter', () => {
  const lines = [line(1, 'Loading <b>Model</b>'), line(2, 'slow', 'warn', 'server'), line(3, 'no GPU', 'error', 'studio')]
  const ns = (f: Partial<Parameters<typeof shown>[1]>) => shown(lines, { search: '', level: 'all', source: 'all', ...f }).map(l => l.n)
  it('is by text, level and source', () => {
    expect(ns({})).toEqual([1, 2, 3])
    expect(ns({ search: ' model ' })).toEqual([1])
    expect(ns({ search: '<b>' })).toEqual([1])
    expect(ns({ search: '.*' })).toEqual([])
    expect(ns({ level: 'warn' })).toEqual([2, 3])
    expect(ns({ level: 'error' })).toEqual([3])
    expect(ns({ source: 'server' })).toEqual([2])
    expect(ns({ level: 'warn', source: 'backend' })).toEqual([])
  })
  it('copies what it shows, as text', () => {
    expect(asText(shown(lines, { search: '', level: 'error', source: 'all' }))).toBe('2026-11-29T01:02:03.000Z ERROR [Studio] no GPU')
  })
})

describe('the rest', () => {
  it('keeps runs of lines in place as lines are added and dropped', () => {
    const [a, b] = [blocks(many(50, 200)), blocks(many(60, 200))]
    expect(a.map(r => r.length)).toEqual([50, 100, 50])
    expect(b[1]).toEqual(a[1])
    expect(blocks([])).toEqual([])
  })
  it('has a time for a line that has one', () => {
    expect(clock('2026-11-29T01:02:03.000Z')).toMatch(/^\d\d:02:03$/)
    for (const none of [null, '', 'x']) expect(clock(none)).toBe('--:--:--')
  })
  it('makes plain that the backend failed to start, or has stopped', () => {
    expect(backendProblem({ state: 'failed', reason: 'no Java' })).toEqual({ title: 'The Fornax backend did not start', reason: 'no Java' })
    expect(backendProblem({ state: 'stopped', reason: null })?.title).toBe('The Fornax backend has stopped')
    for (const fine of [null, { state: 'running' as const, reason: null }, { state: 'starting' as const, reason: null }]) expect(backendProblem(fine)).toBeNull()
  })
})

describe('scrollKey', () => {
  it('stops following for any key that scrolls up, Shift+Space too, and goes on at End', () => {
    for (const key of ['ArrowUp', 'PageUp', 'Home']) expect(scrollKey({ key, shiftKey: false }), key).toBe('up')
    expect(scrollKey({ key: ' ', shiftKey: true })).toBe('up')
    expect(scrollKey({ key: ' ', shiftKey: false })).toBeNull()
    expect(scrollKey({ key: 'End', shiftKey: false })).toBe('end')
    expect(scrollKey({ key: 'ArrowDown', shiftKey: false })).toBeNull()
  })
})
