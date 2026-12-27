'use client'

import { Alert, ChoiceGroup } from '@liberation-data/desk/react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import { loadStatus } from './api'
import type { Kind, Model, Placement } from './api'
import { OtherApps } from './OtherApps'
import { useChangePlacement } from './usePlacement'

/** Settings → Server's choice (fornax-studio#338): the shared Fornax4j server, opt-in, or Studio's own, private to it, the default. */
export type Choice = 'shared' | 'private'

/**
 * Where models run, as the desktop app keeps it (server-choice.cjs), which owns it and sends it to every window as it
 * changes: what is chosen; the engine the backend runs (`shared`, `studio`, or `server`, a server inside it, which only
 * FORNAX_STUDIO_ENGINE chooses now); who chose that: the choice, FORNAX_STUDIO_ENGINE (which wins), or FORNAX_SERVER (a
 * server elsewhere); whether a change is under way, from either window; what the last change said; and `seq`, which
 * counts changes. Whether the shared server is stopped isn't here: it is the backend's, in its placement
 * ({@link stoppedIn}), which a window reads again on each change.
 */
export interface ServerChoiceState {
  choice: Choice
  engine: 'shared' | 'studio' | 'server'
  by: 'settings' | 'environment' | 'fornax-server'
  busy: boolean
  message: string
  seq: number
}

/** What the store needs of the desktop app: the state, asked once, and each change as it is sent. */
type Source = Pick<StudioNative, 'serverChoice' | 'onServerChoice'>

/**
 * The page's view of the desktop app's state, for useSyncExternalStore: it hears the app's changes while anything shows
 * it, and asks for the state as it starts to, keeping the newest it has been given (by `seq`). It changes nothing itself.
 */
export function serverChoiceStore(source: () => Source | undefined) {
  let latest: ServerChoiceState | null = null
  let unhear: (() => void) | null = null
  const listeners = new Set<() => void>()
  const take = (s: ServerChoiceState | null) => {
    if (!s || (latest && s.seq < latest.seq)) return
    latest = s
    listeners.forEach(l => l())
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    const native = source()
    if (!unhear && native?.onServerChoice && native.serverChoice) {
      unhear = native.onServerChoice(take)
      native.serverChoice().then(take, () => {})
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        unhear?.()
        unhear = null
      }
    }
  }
  return { subscribe, get: () => latest }
}

const store = serverChoiceStore(() => (typeof window !== 'undefined' ? window.studioNative : undefined))

/** Where models run, from the desktop app; null until it answers, and in a browser, where there is no choice. */
export function useServerChoice(): ServerChoiceState | null {
  return useSyncExternalStore(store.subscribe, store.get, () => null)
}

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

/**
 * Whether the backend's placement says the shared server is stopped (Stop server holds the backend off it): only when it
 * says `stopped: true`; absent, false, or a placement not read (undefined) or that can't be (null), it isn't.
 */
export const stoppedIn = (placement: Placement | null | undefined): boolean => placement?.stopped === true

/** Whether the backend runs on the shared server now: chosen, and not stopped by Stop server, as the placement says. */
export const onShared = (s: ServerChoiceState, stopped: boolean): boolean => s.engine === 'shared' && !stopped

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
 * shared server that is stopped (`stopped`, as the placement says), nothing runs that would be lost. Not known to be
 * stopped (`stopped` undefined: the placement not read for the newest change), it is taken to run. When `load` can't
 * say what runs, it asks, saying so.
 */
export function askBefore(to: Choice, state: ServerChoiceState, stopped: boolean | undefined, load: () => Promise<readonly Model[]>): Promise<Ask | null> {
  if (state.by !== 'settings' || (state.engine === 'shared' && stopped === true)) return Promise.resolve(null)
  const fromShared = onShared(state, stopped === true)
  return load().then(
    models => switchAsk(to, fromShared, whatGoes(fromShared, models)),
    () => asking(to, `Studio couldn’t check what is loaded or running. Switching may ${fromShared ? 'stop work Studio is running' : 'unload models and stop work'}.`),
  )
}

/** Who chose what runs, when it isn't this choice; or that the shared server is stopped (`stopped`, as the placement says). */
export function choiceNote(s: ServerChoiceState, stopped: boolean): string | null {
  if (s.by === 'environment') return 'FORNAX_STUDIO_ENGINE chooses where models run when Studio starts, and wins over this choice, which is kept for when it is unset.'
  if (s.by === 'fornax-server') return 'Studio runs its models on the Fornax4j server FORNAX_SERVER names, so this choice has no effect while that is set.'
  if (s.engine === 'shared' && stopped) return 'The shared server is stopped. Start it with Start server in Memory.'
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
 * there is no choice, only that address, when such a server runs. It shows the desktop app's state, and keeps none;
 * whether the shared server is stopped it reads in the backend's placement, as it opens and on each change.
 */
export function ServerSettings({ placement }: { placement: Placement | null }) {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const state = useServerChoice()
  // Unknown (undefined) until the read for the newest change answers: a placement from before it may be stale.
  const read = useChangePlacement(state?.seq)
  const stopped = read.known ? stoppedIn(read.placement) : undefined
  const [asking, setAsking] = useState<{ to: Choice; ask: Ask } | null>(null)
  // Not disabled while what runs is read, so that the alert finds focus on the card to give it back to.
  const checking = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const changesHere = useFocusBack(state?.busy ?? false, panel, 'input:checked')

  const go = (to: Choice) => {
    setAsking(null)
    changesHere()
    void native?.saveServerChoice?.(to)
  }
  const choose = (to: Choice) => {
    if (!state || to === state.choice || state.busy || checking.current) return
    checking.current = true
    askBefore(to, state, stopped, () => loadStatus().then(s => s.models)).then(ask => {
      checking.current = false
      if (ask) setAsking({ to, ask })
      else go(to)
    })
  }
  return (
    <ServerSettingsView panel={panel} state={state} stopped={stopped === true} placement={placement} desktop={!!native?.serverChoice} asking={asking?.ask ?? null}
      onChoose={choose} onCancel={() => setAsking(null)} onConfirm={() => asking && go(asking.to)} />
  )
}

/** Settings → Server as the state says it: the cards, disabled while a change is under way, what it said, and the question. */
export function ServerSettingsView({ panel, state, stopped, placement, desktop, asking, onChoose, onCancel, onConfirm }: {
  panel?: RefObject<HTMLDivElement | null>
  state: ServerChoiceState | null
  stopped: boolean
  placement: Placement | null
  desktop: boolean
  asking: Ask | null
  onChoose(to: Choice): void
  onCancel(): void
  onConfirm(): void
}) {
  const note = state && choiceNote(state, stopped)
  return (
    <div ref={panel} className="desk-text-small studio-other-apps">
      {state && (
        <ChoiceGroup<Choice>
          label="Where models run"
          options={OPTIONS.map(o => ({ ...o, disabled: state.busy }))}
          value={state.choice}
          onChange={onChoose}
        />
      )}
      {note && <p>{note}</p>}
      {desktop && <span className="desk-text-muted" role="status">{state?.message ?? ''}</span>}
      {placement?.inProcess && <OtherApps placement={placement} />}
      {asking && (
        <Alert open destructive title={asking.title} message={asking.message} confirmLabel={asking.confirmLabel}
          cancelLabel={asking.cancelLabel} onCancel={onCancel} onConfirm={onConfirm} />
      )}
    </div>
  )
}
