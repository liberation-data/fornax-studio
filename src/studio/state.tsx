'use client'

import { useDesk, useDeskState, useWindowId } from '@liberation-data/desk/react'
import type { WindowId } from '@liberation-data/desk'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { loadModel, loadStatus, unloadModel } from './api'
import type { Kind, Model, Status } from './api'
import { finished as noteFinished, inView, NONE, pageAttended, settle } from './unseen'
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
  load: (id: string) => Promise<void>
  unload: (id: string) => Promise<void>
  /** A load or unload asked for from the Models or Memory window, and not yet answered. */
  pending: ReadonlySet<string>
  /** Each window's results the person hasn't looked at yet, counted on its dock item. */
  unseen: Unseen
  /** A window has a result: unseen, unless the window is in view. Windows call it through useFinished. */
  finished: (window: WindowId | null, result: string) => void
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
    ?? [...usable].sort((a, b) => a.sizeBytes - b.sizeBytes)[0] ?? null
}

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

const pageShowing = () => pageAttended(document)
// The three ways back that Desk’s watchAttention listens for, and blur too: leaving for another app keeps counts that come next.
const watchPage = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed)
  window.addEventListener('focus', changed)
  window.addEventListener('blur', changed)
  return () => {
    document.removeEventListener('visibilitychange', changed)
    window.removeEventListener('focus', changed)
    window.removeEventListener('blur', changed)
  }
}
/** Whether the page is being looked at: not in a hidden tab, nor a minimised app, nor one behind another app. */
const usePageShown = (): boolean => useSyncExternalStore(watchPage, pageShowing, () => true)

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

  const [outage] = useState(outages)

  const desk = useDesk()
  const deskState = useDeskState()
  const pageShown = usePageShown()
  const [unseen, setUnseen] = useState<Unseen>(NONE)
  useEffect(() => setUnseen(u => settle(u, deskState, pageShown)), [unseen, deskState, pageShown])
  const finished = useCallback((id: WindowId | null, result: string) => {
    if (id === null) return
    setUnseen(u => noteFinished(u, id, result, inView(desk.getState(), id, pageShowing())))
  }, [desk])

  const refresh = useCallback(() => {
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
    )
  }, [outage])

  useEffect(() => {
    setWanted(remembered())
    refresh()
    // Often enough to see a load finish or an idle model unloaded; it reads files' sizes, nothing more.
    const timer = window.setInterval(refresh, 3000)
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

  const track = useCallback(
    (id: string, work: () => Promise<unknown>) => {
      setPending(all => new Set([...all, id]))
      refresh()
      return work()
        .then(() => undefined)
        .finally(() => {
          setPending(all => new Set([...all].filter(p => p !== id)))
          refresh()
        })
    },
    [refresh],
  )
  const load = useCallback((id: string) => track(id, () => loadModel(id)), [track])
  const unload = useCallback((id: string) => track(id, () => unloadModel(id)), [track])

  const value = useMemo(
    () => ({ status, problem, refresh, chosen, choose, load, unload, pending, unseen, finished }),
    [status, problem, refresh, chosen, choose, load, unload, pending, unseen, finished],
  )
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>
}
