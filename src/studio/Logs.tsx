'use client'

import { hostLogs } from '@liberation-data/desk'
import type { DeskLogSource } from '@liberation-data/desk'
import { Button, Loading, PopUpButton, TextField, Toggle } from '@liberation-data/desk/react'
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EMPTY, SOURCES, added, asText, backendProblem, behind, blocks, clock, earlier, resumed, scrollKey, shown } from './logLines'
import type { Backend, Filter, Held, Line, LogFeed } from './logLines'
import { sourceName } from './logLines'
import { isHosted } from './hosted'
import { firstLog, hostFeed } from './hostedLogs'

/** Lines that have not changed are not drawn again; those out of sight are not laid out (content-visibility). */
const Block = memo(function Block({ lines }: { lines: readonly Line[] }) {
  return (
    <div className="studio-logs-block">
      {lines.map(l => (
        <div key={l.n} className="studio-logs-line" data-level={l.level}>
          <span>{clock(l.time)}</span>
          <span>{sourceName(l.source)}</span>
          <span className="studio-logs-text">{l.text}</span>
        </div>
      ))}
    </div>
  )
}, (a, b) => a.lines.length === b.lines.length && a.lines[0] === b.lines[0] && a.lines.at(-1) === b.lines.at(-1))

const ALL: Filter = { search: '', level: 'all', source: 'all' }

/**
 * Why there is no log to show: hosted, the host shares none through Desk's host bridge (fornax-studio#266); else this
 * is a browser, and the server, run from a terminal, says it there.
 */
export const noLogWords = (hosted: boolean): string => hosted
  ? 'This workspace’s host doesn’t share the server’s log.'
  : 'The log is the desktop app’s, and this is a browser: a server run from a terminal says it there.'

/** The Logs window: the app's log, live; hosted, the logs the host shares. */
export function Logs() {
  const native = typeof window === 'undefined' ? undefined : window.studioNative?.logs
  if (native) return <LogView feed={native} />
  if (isHosted()) return <HostedLogs />
  return <p className="studio-browser-note">{noLogWords(false)}</p>
}

/** The host's logs (hostedLogs): its Fornax4j server's first, and the others from the Log menu. */
function HostedLogs() {
  const logs = useMemo(() => hostLogs(), [])
  const [sources, setSources] = useState<readonly DeskLogSource[] | null>(null)
  const [source, setSource] = useState<string | null>(null)
  useEffect(() => {
    if (!logs) return
    let open = true
    void logs.sources().then(list => {
      if (!open) return
      setSources(list)
      setSource(firstLog(list))
    })
    return () => { open = false }
  }, [logs])
  const feed = useMemo(() => (logs && source ? hostFeed(logs, source) : null), [logs, source])
  if (!logs || (sources && !feed)) return <p className="studio-browser-note">{noLogWords(true)}</p>
  if (!sources || !feed || !source) return <Loading label="Asking the host for its logs" />
  const picker = sources.length > 1
    ? <PopUpButton label="Log" labelHidden size="small" value={source} onChange={setSource} options={sources.map(s => ({ value: s.id, label: s.name }))} />
    : null
  return <LogView key={source} feed={feed} hosted picker={picker} />
}

/** One log, live: Studio's own, or hosted one of the host's, which has no backend, no file and its own sources' words. */
function LogView({ feed: native, hosted = false, picker = null }: { feed: LogFeed; hosted?: boolean; picker?: ReactNode }) {
  const [held, setHeld] = useState<Held>(EMPTY)
  const [backend, setBackend] = useState<Backend | null>(null)
  const [paused, setPaused] = useState(false)
  const [wrap, setWrap] = useState(false)
  const [filter, setFilter] = useState<Filter>(ALL)
  const [note, setNote] = useState('')
  // Why the log could not be had: kept until it is, where a note from say() lasts four seconds and goes.
  const [failed, setFailed] = useState('')
  const pausedNow = useRef(false)
  const newest = useRef(-Infinity)
  const box = useRef<HTMLDivElement>(null)
  // Set before lines go in above, so the ones in view stay where they are.
  const keep = useRef<number | null>(null)

  const start = () => native.start().then(s => {
    // A host answers null for a log it no longer has, or when it failed: said, rather than an empty log.
    if (!s) return hosted ? setFailed('The host didn’t send this log. Open Logs again to ask once more.') : undefined
    setFailed('')
    newest.current = s.lines.at(-1)?.n ?? -Infinity
    setHeld({ ...EMPTY, lines: s.lines, older: s.older })
    setBackend(s.backend)
  }, () => setFailed('The log could not be read'))

  useEffect(() => {
    const offLines = native.onLines(batch => {
      newest.current = batch.lines.at(-1)?.n ?? newest.current
      setHeld(h => added(h, batch, pausedNow.current))
    })
    const offBackend = native.onBackend?.(setBackend) ?? (() => {})
    void start()
    return () => {
      offLines()
      offBackend()
      native.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native])

  const pause = (on: boolean) => {
    if (pausedNow.current === on) return
    pausedNow.current = on
    setPaused(on)
    if (on) return
    // Reading back may have let the newest lines go: then the app's own copy of them is read again.
    if (behind(held, newest.current)) void start()
    else setHeld(resumed)
  }

  const found = useDeferredValue(filter)
  const lines = useMemo(() => shown(held.lines, found), [held.lines, found])
  const runs = useMemo(() => blocks(lines), [lines])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (keep.current !== null) el.scrollTop = el.scrollHeight - keep.current
    else if (!pausedNow.current) el.scrollTop = el.scrollHeight
    keep.current = null
  }, [runs, wrap, paused])

  const readEarlier = () => {
    const before = held.older
    if (!before) return
    pause(true)
    void native.older(before).then(page => {
      if (!page) return
      setHeld(h => {
        // Following again by now, a page would push the newest lines out. One not added leaves the view alone.
        const next = pausedNow.current ? earlier(h, page, before) : h
        const el = box.current
        if (next !== h) keep.current = el ? el.scrollHeight - el.scrollTop : null
        return next
      })
    })
  }

  // Scrolling up stops following: the line being read would be carried away.
  const onWheel = (e: { deltaY: number }) => {
    if (e.deltaY < 0 && box.current && box.current.scrollHeight > box.current.clientHeight) pause(true)
  }
  const onKeyDown = (e: { key: string; shiftKey: boolean }) => {
    const to = scrollKey(e)
    if (to) pause(to === 'up')
  }

  const say = (text: string) => {
    setNote(text)
    window.setTimeout(() => setNote(n => (n === text ? '' : n)), 4000)
  }
  const problem = backendProblem(backend)
  return (
    <div className="studio-logs" data-wrap={wrap || undefined}>
      {problem && (
        <p className="studio-logs-failed" role="alert">
          <strong>{problem.title}</strong>
          {problem.reason}
        </p>
      )}
      <div className="studio-logs-bar">
        {picker}
        <TextField label="Search" labelHidden placeholder="Search" value={filter.search} onChange={e => setFilter({ ...filter, search: e.target.value })} />
        <PopUpButton label="Level" labelHidden size="small" value={filter.level} onChange={level => setFilter({ ...filter, level })}
          options={[{ value: 'all', label: 'Every level' }, { value: 'warn', label: 'Warnings and errors' }, { value: 'error', label: 'Errors' }]} />
        {!hosted && (
          <PopUpButton label="Source" labelHidden size="small" value={filter.source} onChange={source => setFilter({ ...filter, source })}
            options={[{ value: 'all', label: 'Every source' }, { value: 'studio', label: SOURCES.studio }, { value: 'backend', label: SOURCES.backend }, { value: 'server', label: SOURCES.server }]} />
        )}
        <Toggle label="Wrap" checked={wrap} onChange={setWrap} />
        <Toggle label="Follow" checked={!paused} onChange={on => pause(!on)} />
      </div>
      {/* Focusable, so the keyboard scrolls it; not a live region, which would read every line of an engine's. */}
      <div ref={box} className="studio-logs-lines" role="log" aria-live="off" aria-label="Log lines" tabIndex={0} onWheel={onWheel} onKeyDown={onKeyDown}>
        {runs.map(run => <Block key={Math.floor((run[0]?.n ?? 0) / 100)} lines={run} />)}
      </div>
      <div className="studio-logs-foot">
        <span role="status">
          {note || failed || [
            lines.length === held.lines.length ? `${lines.length.toLocaleString()} lines` : `${lines.length.toLocaleString()} of ${held.lines.length.toLocaleString()} lines`,
            paused && held.waiting.length ? `${held.waiting.length.toLocaleString()}${held.waiting.length >= 5000 ? '+' : ''} new` : '',
            held.dropped ? `${held.dropped.toLocaleString()} came too fast to show${hosted ? '' : ': they are in the file'}` : '',
          ].filter(Boolean).join(' · ')}
        </span>
        <Button size="small" disabled={!held.older} onClick={readEarlier}>Earlier Lines</Button>
        <Button size="small" onClick={() => void navigator.clipboard.writeText(asText(lines)).then(() => say('Copied what is shown'), () => say('Could not reach the clipboard'))}>Copy</Button>
        {native.open && (
          <Button size="small" onClick={() => void native.open?.().then(why => say(why ? `Could not open the file: ${why}` : 'Opened the file'))}>Open File</Button>
        )}
      </div>
    </div>
  )
}
