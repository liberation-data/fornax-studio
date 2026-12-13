/* The Logs window's lines: what is held, bounded, and what of it is shown. The log itself is log.cjs's. */

export type Level = 'info' | 'warn' | 'error'
export type Source = 'studio' | 'backend' | 'server'
export interface Entry {
  readonly time: string | null
  readonly level: Level
  /** Studio's own: a Source. A host's log's: the host's word for it (hostedLogs). */
  readonly source: string
  readonly text: string
  /** Where it starts in the file, when it is there. */
  readonly at?: number
}
export interface Line extends Entry {
  /** Its own number: what the app gave it, or, for one from the file, a number below all of those. */
  readonly n: number
}
export interface Backend {
  readonly state: 'starting' | 'running' | 'failed' | 'stopped'
  readonly reason: string | null
}
export interface Batch {
  readonly lines: readonly Line[]
  /** Lines left out of what came live, as too many came at once; they are in the file. */
  readonly dropped: number
}
export interface LogsNative {
  start(): Promise<{ lines: Line[]; older: number | null; backend: Backend } | null>
  stop(): void
  older(before: number): Promise<{ entries: Entry[]; start: number } | null>
  /** Opens the log file; resolves to why it could not, or ''. */
  open(): Promise<string | null>
  onLines(listener: (batch: Batch) => void): () => void
  onBackend(listener: (backend: Backend) => void): () => void
}

/**
 * What the Logs window reads: Studio's own log (LogsNative) or, hosted, one of the host's (hostedLogs). A host's has
 * no backend and no file to open.
 */
export interface LogFeed {
  start(): Promise<{ lines: Line[]; older: number | null; backend: Backend | null } | null>
  stop(): void
  older(before: number): Promise<{ entries: readonly Entry[]; start: number } | null>
  onLines(listener: (batch: Batch) => void): () => void
  onBackend?(listener: (backend: Backend) => void): () => void
  open?(): Promise<string | null>
}

/** The most lines held, so an engine's hours of them hold no more memory than this. */
export const MOST = 5000
/** The most lines that are waiting while the view is paused. */
export const MOST_WAITING = 5000

export interface Held {
  readonly lines: readonly Line[]
  /** Added while paused, not shown yet. */
  readonly waiting: readonly Line[]
  /** Where in the file earlier lines end, 0 or null when there are none. */
  readonly older: number | null
  readonly dropped: number
}
export const EMPTY: Held = { lines: [], waiting: [], older: null, dropped: 0 }

const last = (lines: readonly Line[], most: number) => (lines.length > most ? lines.slice(-most) : lines)

/** A batch that came live: at the end, or waiting while paused. Lines already held are not added again. */
export function added(held: Held, batch: Batch, paused: boolean): Held {
  const newest = held.waiting.at(-1)?.n ?? held.lines.at(-1)?.n ?? -Infinity
  const fresh = batch.lines.filter(l => l.n > newest)
  const dropped = held.dropped + batch.dropped
  if (paused) return { ...held, dropped, waiting: last([...held.waiting, ...fresh], MOST_WAITING) }
  const all = [...held.lines, ...held.waiting, ...fresh]
  const lines = last(all, MOST)
  // Lines that have gone are read back from the file: what is earlier is now before the first one left with a place in
  // it, as log.cjs's follow() finds it. Lines with none (a host's) leave none to read back from: the old place would
  // skip the lines that went.
  return { ...held, dropped, lines, waiting: [], older: lines === all ? held.older : lines.find(l => l.at !== undefined)?.at ?? null }
}

/** On again: what waited is shown. */
export const resumed = (held: Held): Held => added(held, { lines: [], dropped: 0 }, false)

/** An earlier page of the file, before the lines held. Reading back drops the newest to keep the bound. Once
 * only: a page asked for from where the lines no longer start is left. */
export function earlier(held: Held, page: { entries: readonly Entry[]; start: number }, before = held.older): Held {
  if (before !== held.older) return held
  const first = Math.min(0, held.lines[0]?.n ?? 0)
  const lines = page.entries.map((e, i): Line => ({ ...e, n: first - page.entries.length + i }))
  return { ...held, lines: [...lines, ...held.lines].slice(0, Math.max(MOST, lines.length)), older: page.start }
}

/** Whether reading back has dropped the newest lines, so going on live needs them read again: what waits, if any does, isn't next. */
export const behind = (held: Held, newest: number): boolean => (held.lines.at(-1)?.n ?? -Infinity) < (held.waiting[0] ? held.waiting[0].n - 1 : newest)

export interface Filter {
  readonly search: string
  readonly level: 'all' | 'warn' | 'error'
  readonly source: 'all' | string
}

export function shown(lines: readonly Line[], { search, level, source }: Filter): readonly Line[] {
  const wanted = search.trim().toLowerCase()
  if (!wanted && level === 'all' && source === 'all') return lines
  return lines.filter(l =>
    (level === 'all' || l.level === 'error' || (level === 'warn' && l.level === 'warn'))
    && (source === 'all' || l.source === source)
    && (!wanted || l.text.toLowerCase().includes(wanted)))
}

export const SOURCES: Record<Source, string> = { studio: 'Studio', backend: 'Backend', server: 'Server' }

/** A line's source as shown: Studio's own by name, a host's in the host's own word. */
export const sourceName = (source: string): string => Object.hasOwn(SOURCES, source) ? SOURCES[source as Source] : source

/** A line's time of day, where the person is. */
export function clock(time: string | null): string {
  const at = time === null ? NaN : Date.parse(time)
  if (Number.isNaN(at)) return '--:--:--'
  return new Date(at).toTimeString().slice(0, 8)
}

export const asText = (lines: readonly Line[]): string =>
  lines.map(l => `${l.time ?? ''} ${l.level.toUpperCase()} [${sourceName(l.source)}] ${l.text}`.trim()).join('\n')

/** Runs of lines that keep their place as lines are added, so adding some draws again only the last run. */
export function blocks(lines: readonly Line[], size = 100): readonly (readonly Line[])[] {
  const out: Line[][] = []
  let key = NaN
  for (const line of lines) {
    const k = Math.floor(line.n / size)
    if (k !== key) out.push([])
    out.at(-1)?.push(line)
    key = k
  }
  return out
}

/** What a key does to the view: one that scrolls up stops following, and End goes on. */
export function scrollKey({ key, shiftKey }: { key: string; shiftKey: boolean }): 'up' | 'end' | null {
  if (['ArrowUp', 'PageUp', 'Home'].includes(key) || (key === ' ' && shiftKey)) return 'up'
  return key === 'End' ? 'end' : null
}

export function backendProblem(backend: Backend | null): { title: string; reason: string } | null {
  if (backend?.state === 'failed') return { title: 'The Fornax backend did not start', reason: backend.reason ?? 'The reason is not known.' }
  if (backend?.state === 'stopped') return { title: 'The Fornax backend has stopped', reason: backend.reason ?? 'The reason is not known.' }
  return null
}
