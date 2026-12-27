import { useEffect, useState } from 'react'
import { loadPlacement } from './api'
import type { FeatureUse, Placement } from './api'

/**
 * The backend's placement, read as a window opens and again whenever `following` changes (such as where the polled
 * status lists models, so the window follows a switch made while it is open) or `again` does (a count the window raises
 * to ask again, on Refresh): undefined until it first answers, null if it can't (an older backend). Until a new read
 * answers, the one before stands. With `rereadMs`, a read that fails is made again after that long, until one answers.
 */
export function usePlacement(following?: unknown, again?: number, rereadMs?: number): Placement | null | undefined {
  const [placement, setPlacement] = useState<Placement | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () => loadPlacement().then(p => live && setPlacement(p), () => {
      if (!live) return
      setPlacement(null)
      if (rereadMs !== undefined) timer = setTimeout(read, rereadMs)
    })
    read()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [following, again, rereadMs])
  return placement
}

/**
 * Whether `placement` is the one read for the newest change: neither unknown (undefined until a read answers, null when
 * it can't) nor still `before`, the one read before that change, which stands while the new read is under way.
 */
export const readNow = (placement: Placement | null | undefined, before: Placement | null | undefined): boolean =>
  placement != null && placement !== before

/** How long a window waits to read the placement again after a read that couldn't be made. */
export const REREAD_MS = 3_000

/**
 * The backend's placement for a window that acts on it (Memory's Stop server and Start server, Settings → Server): read
 * as it opens and again on each `change` (the desktop app's `seq`), and `known` once the read for the newest change has
 * answered. A read that can't be made (the backend starting, say) is made again every {@link REREAD_MS}, so the window
 * doesn't wait for the next change to know.
 */
export function useChangePlacement(change: unknown): { placement: Placement | null | undefined; known: boolean } {
  const placement = usePlacement(change, undefined, REREAD_MS)
  // The placement shown when the newest change came, which stands until the read it started answers.
  const [read, setRead] = useState({ change, before: placement })
  if (read.change !== change) setRead({ change, before: placement })
  return { placement, known: readNow(placement, read.before) }
}

/** Where `feature` runs, as the placement says; undefined until it answers, or when it doesn't say (an older backend). */
export const featureUse = (placement: Placement | null | undefined, feature: string): FeatureUse | undefined =>
  placement?.features[feature]
