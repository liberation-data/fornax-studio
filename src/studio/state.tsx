'use client'

import { useDesk, useDeskState, useWindowId } from '@liberation-data/desk/react'
import { attended, attentionOn, watchAttention } from '@liberation-data/desk'
import type { WindowId } from '@liberation-data/desk'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { loadModel, loadStatus, pinModel, unloadModel } from './api'
import type { Kind, Model, Status } from './api'
import { finished as noteFinished, NONE, seen, settle } from './unseen'
import type { Unseen } from './unseen'

/**
 * What every window shares: the backend's status (the models in the cache, which are loaded, the memory in use), read
 * every few seconds and after anything that changes it, the model chosen for each kind of work, and the results not
 * yet seen.
 */
interface Studio {
  status: Status | null
  /** Why the status could not be read, when it could not: the backend is down, most likely. */
  problem: string | null
  refresh: () => void
  chosen: (kind: Kind) => Model | null
  choose: (kind: Kind, id: string) => void
  /** Loads a model, with that context size where one is chosen. */
  load: (id: string, contextLength?: number) => Promise<void>
  unload: (id: string) => Promise<void>
  /** Pins a model on the server, or unpins it (`pinned` false): a server's alone. */
  pin: (id: string, pinned: boolean, contextLength?: number) => Promise<void>
  /** A load, unload or pin asked for from the Models or Memory window, and not yet answered. */
  pending: ReadonlySet<string>
  /** Why the last load, unload or pin of a model failed, by its id, in the backend's words, until the next is asked. */
  failures: ReadonlyMap<string, string>
  /** Each window's results the person hasn't looked at yet, counted on its dock item. */
  unseen: Unseen
  /** A window has a result: unseen, unless the window is looked at. Windows call it through useFinished. */
  finished: (window: WindowId | null, result: string) => void
  /**
   * A larger context asked for from another window (a chat whose prompt was too long): the model, and the size that was
   * too small. The Models window takes it up, opening its picker once the model is unloaded.
   */
  largerContext: LargerContext | null
  /** Opens the Models window to choose a larger context for the model: `above` is the size that was too small; null, once the Models window has taken the ask up, clears it. */
  askLargerContext: (ask: LargerContext | null) => void
}

/** A larger context asked for: the model, the size that was too small, where it is known, and whether it was pinned. */
export interface LargerContext {
  readonly id: string
  readonly above: number | null
  /** The unload unpins it, so the picker pins it again with the size chosen rather than only loading it. */
  readonly pinned: boolean
}

const StudioContext = createContext<Studio | null>(null)

export function useStudio(): Studio {
  const studio = useContext(StudioContext)
  if (!studio) throw new Error('useStudio outside the studio')
  return studio
}

const CHOSEN = 'fornax-studio.chosen'
// Where the choices were kept before the rename, read until the app saves its own.
const CHOSEN_BEFORE = 'kiln-studio.chosen'
export const remembered = (storage: Pick<Storage, 'getItem'> = window.localStorage): Partial<Record<Kind, string>> => {
  try {
    return JSON.parse(storage.getItem(CHOSEN) ?? storage.getItem(CHOSEN_BEFORE) ?? '{}') as Partial<Record<Kind, string>>
  } catch {
    return {}
  }
}

/**
 * The model a kind starts with, when it is in the cache, rather than the smallest: Inspect's presets are made for
 * Qwen3-VL, and the smallest vision model, PaddleOCR-VL, only reads text; Whisper large-v3-turbo is the default
 * transcription model (as fornax transcribe's), where the smallest, base.en, hears English alone.
 */
const PREFERRED: Partial<Record<Kind, string>> = { vision: 'vision:qwen3-vl-4b', transcription: 'transcription:whisper-large-v3-turbo' }

/**
 * The model a window uses when none has been chosen, or the one chosen has gone: one already loaded, else the kind's
 * preferred one, else the smallest that can be, as the quickest to try.
 */
export function defaultModel(models: readonly Model[], kind: Kind, wanted?: string): Model | null {
  const ofKind = models.filter(m => m.kind === kind)
  const asked = ofKind.find(m => m.id === wanted && m.available)
  if (asked) return asked
  const usable = ofKind.filter(m => m.available)
  return usable.find(m => m.loaded) ?? usable.find(m => m.id === PREFERRED[kind])
    ?? [...usable].sort((a, b) => sized(a.sizeBytes) - sized(b.sizeBytes))[0] ?? null
}

/** A size to order by: one not known (a server's model it doesn't size, -1) after every known one. */
const sized = (n: number): number => (n >= 0 ? n : Number.MAX_SAFE_INTEGER)

/**
 * Whether a status that couldn't be read means the backend is down. Once it has answered, one request that fails says
 * nothing (a laptop waking drops them), so what is shown doesn't change and change back; two in a row do.
 */
export function outages() {
  let failures = 0
  let known = false
  return {
    answered() {
      failures = 0
      known = true
    },
    failed: (why: string): string | null => (++failures > 1 || !known ? why : null),
  }
}

/** How a window says it has a result, by an id of its own (its file's URL), to be counted until it is seen. */
export function useFinished(): (result: string) => void {
  const { finished } = useStudio()
  const here = useWindowId()
  return useCallback((result: string) => finished(here, result), [finished, here])
}

export function StudioProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [wanted, setWanted] = useState<Partial<Record<Kind, string>>>({})
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map())
  const [largerContext, setLargerContext] = useState<LargerContext | null>(null)

  const [outage] = useState(outages)

  const desk = useDesk()
  const deskState = useDeskState()
  const [unseen, setUnseen] = useState<Unseen>(NONE)
  // A window that has closed took its results with it.
  useEffect(() => setUnseen(u => settle(u, deskState)), [unseen, deskState])
  // A window's results are seen once it is looked at: Desk watches the desk, the tab and the app for each with a count.
  // Its rule asks the page as it checks, so a window focused while Studio is behind another app keeps its count.
  const counted = Object.keys(unseen).join('\n')
  useEffect(() => {
    const stops = counted.split('\n').filter(Boolean).map(id => watchAttention(desk, id, () => setUnseen(u => seen(u, id))))
    return () => stops.forEach(stop => stop())
  }, [desk, counted])
  const finished = useCallback((id: WindowId | null, result: string) => {
    if (id === null) return
    setUnseen(u => noteFinished(u, id, result, attended(attentionOn(desk, id))))
  }, [desk])

  // How many status requests are under way: the timer asks again only once the last has answered.
  const asking = useRef(0)
  const refresh = useCallback(() => {
    asking.current++
    loadStatus().then(
      s => {
        outage.answered()
        setStatus(s)
        setProblem(null)
      },
      (e: unknown) => {
        const why = outage.failed(e instanceof Error ? e.message : String(e))
        if (why !== null) setProblem(why)
      },
    ).finally(() => { asking.current-- })
  }, [outage])

  useEffect(() => {
    setWanted(remembered())
    refresh()
    // Often enough to see a load finish or an idle model unloaded. Here it reads files' sizes; with a server, it asks the
    // server for its models, which may be slow to answer: a request still waiting isn't joined by another.
    const timer = window.setInterval(() => { if (asking.current === 0) refresh() }, 3000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const choose = useCallback((kind: Kind, id: string) => {
    setWanted(all => {
      const next = { ...all, [kind]: id }
      try {
        window.localStorage.setItem(CHOSEN, JSON.stringify(next))
      } catch {
        // Chosen for this visit only.
      }
      return next
    })
  }, [])

  const chosen = useCallback((kind: Kind) => defaultModel(status?.models ?? [], kind, wanted[kind]), [status, wanted])

  // A failure is kept for its model, to be said in its detail in Models (a server's refusal names the server), and never thrown on:
  // the buttons that ask don't wait for the answer.
  const track = useCallback(
    (id: string, work: () => Promise<unknown>) => {
      setPending(all => new Set([...all, id]))
      setFailures(all => withFailure(all, id, null))
      refresh()
      return work()
        .then(() => undefined, (e: unknown) => setFailures(all => withFailure(all, id, e instanceof Error ? e.message : String(e))))
        .finally(() => {
          setPending(all => new Set([...all].filter(p => p !== id)))
          refresh()
        })
    },
    [refresh],
  )
  const load = useCallback((id: string, contextLength?: number) => track(id, () => loadModel(id, contextLength)), [track])
  const unload = useCallback((id: string) => track(id, () => unloadModel(id)), [track])
  const pin = useCallback((id: string, pinned: boolean, contextLength?: number) => track(id, () => pinModel(id, pinned, contextLength)), [track])

  const askLargerContext = useCallback((ask: LargerContext | null) => {
    setLargerContext(ask)
    if (ask) desk.open('models')
  }, [desk])

  const value = useMemo(
    () => ({ status, problem, refresh, chosen, choose, load, unload, pin, pending, failures, unseen, finished, largerContext, askLargerContext }),
    [status, problem, refresh, chosen, choose, load, unload, pin, pending, failures, unseen, finished, largerContext, askLargerContext],
  )
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>
}

/** `failures` with `id`'s failure set to `why`, or taken away (null); the same map when nothing changes. */
export function withFailure(failures: ReadonlyMap<string, string>, id: string, why: string | null): ReadonlyMap<string, string> {
  if (why === null && !failures.has(id)) return failures
  const next = new Map(failures)
  if (why === null) next.delete(id)
  else next.set(id, why)
  return next
}
