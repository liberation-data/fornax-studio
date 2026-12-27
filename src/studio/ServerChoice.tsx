'use client'

import { Alert, ChoiceGroup } from '@liberation-data/desk/react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import { loadStatus } from './api'
import type { Kind, Model, Placement } from './api'
import { OtherApps } from './OtherApps'

/** Settings → Server's choice (fornax-studio#338): the shared Fornax4j server, opt-in, or Studio's own, private to it, the default. */
export type Choice = 'shared' | 'private'

/**
 * The choice as the desktop app says it (server-choice.cjs): what is chosen; the engine the backend runs (`shared`,
 * `studio`, or `server`, a server inside it, which only FORNAX_STUDIO_ENGINE chooses now); who chose that: the choice,
 * FORNAX_STUDIO_ENGINE (which wins), or FORNAX_SERVER (a server elsewhere); whether Stop server holds Studio off the
 * shared server; and, after a change, why the backend didn't start again, when it didn't.
 */
export interface ServerChoiceState {
  choice: Choice
  engine: 'shared' | 'studio' | 'server'
  by: 'settings' | 'environment' | 'fornax-server'
  held: boolean
  failed?: string
}

// One state for the page, read from the desktop app once and kept as each change answers, so Settings and Memory's
// Server area say the same.
let known: ServerChoiceState | null = null
let asked = false
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Keeps the state the desktop app answered, for every window showing it. */
export function keepServerChoice(state: ServerChoiceState | null): void {
  if (!state) return
  known = state
  listeners.forEach(l => l())
}

/** The choice's state, from the desktop app; null until it answers, and in a browser, where there is no choice. */
export function useServerChoice(): ServerChoiceState | null {
  const state = useSyncExternalStore(subscribe, () => known, () => null)
  useEffect(() => {
    const native = window.studioNative
    if (asked || !native?.serverChoice) return
    asked = true
    native.serverChoice().then(keepServerChoice, () => { asked = false })
  }, [])
  return state
}

// Whether a change is being made, from either window: each waits for it, and one closed and opened again still knows.
let working = false
const change = (now: boolean) => {
  working = now
  listeners.forEach(l => l())
}

/** Runs a change to where models run, with every window that makes one busy until it is over. */
export const changing = <T,>(work: () => Promise<T>): Promise<T> => {
  change(true)
  return work().finally(() => change(false))
}

export const isChanging = (): boolean => working

export function useChanging(): boolean {
  return useSyncExternalStore(subscribe, isChanging, () => false)
}

/**
 * What a window said of a change, kept with the state it said it of: once another change is made, from either window,
 * it is no longer so, and isn't shown. While the change is under way it always is.
 */
export function useSaid(state: ServerChoiceState | null, busy: boolean): [string, (words: string) => void] {
  const [said, setSaid] = useState<{ words: string; of: ServerChoiceState | null }>({ words: '', of: null })
  return [stillSaid(said, state, busy), words => setSaid({ words, of: known })]
}

export const stillSaid = (said: { words: string; of: ServerChoiceState | null }, now: ServerChoiceState | null, busy: boolean): string =>
  busy || said.of === now ? said.words : ''

/**
 * Focus back on `selector` `within` a window once a change it made is over, when it was lost to the page: a control
 * disabled for the change can't keep it, nor be given it back by the alert that closed. The window calls what this
 * answers as it starts one, so that another window's change takes no focus.
 */
export function useFocusBack(busy: boolean, within: RefObject<HTMLElement | null>, selector: string): () => void {
  const mine = useRef(false)
  useEffect(() => {
    if (busy || !mine.current) return
    mine.current = false
    focusBack(within.current?.querySelector<HTMLElement>(selector), document.activeElement, document.body)
  }, [busy, within, selector])
  return () => { mine.current = true }
}

/** Focuses `to` if nothing else has been focused since: never taken from where the person has moved. */
export function focusBack(to: { focus(options?: FocusOptions): void } | null | undefined, active: unknown, page: unknown): void {
  if (!active || active === page) to?.focus({ preventScroll: true })
}

/** Whether the backend runs on the shared server now: chosen, and not held off it by Stop server. */
export const onShared = (s: ServerChoiceState): boolean => s.engine === 'shared' && !s.held

/** What a model's running work is called, by its kind: "the running video". */
const WORK: Partial<Record<Kind, string>> = {
  chat: 'chat', image: 'image', song: 'song', video: 'video', vision: 'inspection', transcription: 'transcription',
  speech: 'speech', embedding: 'embedding', rerank: 'rerank', stems: 'stem separation',
}

/** "a", "a and b", "a, b and c". */
export function listed(words: readonly string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/**
 * What switching away would lose: on Studio's own models, every model loaded or loading (the backend that holds them
 * stops); on either, the work running (Studio's requests are cut off as its backend starts again). The shared server
 * keeps its models loaded, for the apps that use it, and can't say whose work is running.
 */
export function whatGoes(fromShared: boolean, models: readonly Model[]): { unload: string[]; stop: string[] } {
  const unique = (xs: string[]) => [...new Set(xs)]
  return {
    unload: fromShared ? [] : unique(models.filter(m => m.loaded || m.loading).map(m => m.name)),
    stop: unique(models.filter(m => m.inUse).map(m => WORK[m.kind] ?? m.name)),
  }
}

const NAMES: Record<Choice, string> = { shared: 'Shared', private: 'Private' }

/** The question asked before switching when something would be lost, naming it; null when nothing would be. */
export function switchAsk(to: Choice, fromShared: boolean, goes: { unload: readonly string[]; stop: readonly string[] }): Ask | null {
  if (!goes.unload.length && !goes.stop.length) return null
  const lines = [
    goes.unload.length ? `This will unload ${listed(goes.unload)}.` : null,
    goes.stop.length
      ? fromShared
        ? `This will stop the running ${listed(goes.stop)}, if it is Studio’s: other apps’ work on the shared server goes on.`
        : `This will stop the running ${listed(goes.stop)}.`
      : null,
  ].filter(Boolean)
  return asking(to, lines.join(' '))
}

export interface Ask { title: string; message: string; confirmLabel: string; cancelLabel: string }

const asking = (to: Choice, message: string): Ask =>
  ({ title: `Switch to ${NAMES[to]}?`, message, confirmLabel: `Switch to ${NAMES[to]}`, cancelLabel: 'Cancel' })

/**
 * The question to ask before switching from `state`, or null to switch at once. Where the environment chooses, or on a
 * shared server Studio is held off, nothing runs that would be lost. When `load` can't say what runs, it asks, saying so.
 */
export function askBefore(to: Choice, state: ServerChoiceState, load: () => Promise<readonly Model[]>): Promise<Ask | null> {
  if (state.by !== 'settings' || (state.engine === 'shared' && state.held)) return Promise.resolve(null)
  const fromShared = onShared(state)
  return load().then(
    models => switchAsk(to, fromShared, whatGoes(fromShared, models)),
    () => asking(to, `Studio couldn’t check what is loaded or running. Switching may ${fromShared ? 'stop work Studio is running' : 'unload models and stop work'}.`),
  )
}

/** What is said once a change has taken effect, or why it didn't. */
export function switchedWords(s: ServerChoiceState): string {
  if (s.failed) return `Studio’s backend didn’t start again: ${s.failed} The Logs window has more.`
  if (s.by !== 'settings') return choiceNote(s) ?? ''
  return onShared(s) ? 'Now using the shared server' : s.engine === 'shared' ? 'The shared server is stopped' : 'Now using Studio’s own server'
}

/** Who chose what runs, when it isn't this choice. */
export function choiceNote(s: ServerChoiceState): string | null {
  if (s.by === 'environment') return 'FORNAX_STUDIO_ENGINE chooses where models run when Studio starts, and wins over this choice, which is kept for when it is unset.'
  if (s.by === 'fornax-server') return 'Studio runs its models on the Fornax4j server FORNAX_SERVER names, so this choice has no effect while that is set.'
  if (s.engine === 'shared' && s.held) return 'The shared server is stopped. Start it with Start server in Memory.'
  return null
}

const OPTIONS: { value: Choice; label: string; description: string }[] = [
  {
    value: 'shared', label: 'Shared',
    description: 'On the Fornax4j server your apps share on this computer. Studio joins it, or starts it, and other apps use the models loaded there too. It keeps running after Studio quits; Stop server in Memory ends it. Video needs Private.',
  },
  {
    value: 'private', label: 'Private',
    description: 'On Studio’s own server, which only Studio uses. Its models unload when Studio quits.',
  },
]

/**
 * Settings → Server: in the desktop app, where models run, Shared or Private, taking effect at once (the app starts the
 * backend again with the other engine), after asking first when a loaded model or running work would go. With a server
 * inside the backend (FORNAX_STUDIO_ENGINE=server), its address and key for other apps ({@link OtherApps}). In a browser
 * there is no choice, only that address, when such a server runs.
 */
export function ServerSettings({ placement }: { placement: Placement | null }) {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const state = useServerChoice()
  const busy = useChanging()
  const [said, setSaid] = useSaid(state, busy)
  const [asking, setAsking] = useState<{ to: Choice; ask: Ask } | null>(null)
  // Not disabled while what runs is read, so that the alert finds focus on the card to give it back to.
  const checking = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const changesHere = useFocusBack(busy, panel, 'input:checked')

  const go = (to: Choice) => {
    setAsking(null)
    changesHere()
    void changing(() => {
      setSaid(to === 'shared' ? 'Switching to the shared server…' : 'Switching to Studio’s own server…')
      return Promise.resolve(native?.saveServerChoice?.(to)).then(s => {
        if (!s) return setSaid('The desktop app couldn’t save this choice, so nothing changed.')
        keepServerChoice(s)
        setSaid(switchedWords(s))
      }, () => setSaid('The desktop app couldn’t save this choice, so nothing changed.'))
    })
  }
  const choose = (to: Choice) => {
    if (!state || to === state.choice || busy || checking.current) return
    checking.current = true
    askBefore(to, state, () => loadStatus().then(s => s.models)).then(ask => {
      checking.current = false
      if (ask) setAsking({ to, ask })
      else go(to)
    })
  }
  const note = state && choiceNote(state)
  return (
    <div ref={panel} className="desk-text-small studio-other-apps">
      {state && (
        <ChoiceGroup<Choice>
          label="Where models run"
          options={OPTIONS.map(o => ({ ...o, disabled: busy }))}
          value={state.choice}
          onChange={choose}
        />
      )}
      {note && <p>{note}</p>}
      {native?.serverChoice && <span className="desk-text-muted" role="status">{said}</span>}
      {placement?.inProcess && <OtherApps placement={placement} />}
      {asking && (
        <Alert open destructive title={asking.ask.title} message={asking.ask.message} confirmLabel={asking.ask.confirmLabel}
          cancelLabel={asking.ask.cancelLabel} onCancel={() => setAsking(null)} onConfirm={() => go(asking.to)} />
      )}
    </div>
  )
}
