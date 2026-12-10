import { useEffect, useState } from 'react'
import { loadPlacement } from './api'
import type { FeatureUse, Placement } from './api'

/**
 * The backend's placement, read as a window opens and again whenever `following` changes (such as where the polled
 * status lists models, so the window follows a switch made while it is open) or `again` does (a count the window raises
 * to ask again, on Refresh): undefined until it first answers, null if it can't (an older backend). Until a new read
 * answers, the one before stands.
 */
export function usePlacement(following?: unknown, again?: number): Placement | null | undefined {
  const [placement, setPlacement] = useState<Placement | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadPlacement().then(p => live && setPlacement(p), () => live && setPlacement(null))
    return () => { live = false }
  }, [following, again])
  return placement
}

/** Where `feature` runs, as the placement says; undefined until it answers, or when it doesn't say (an older backend). */
export const featureUse = (placement: Placement | null | undefined, feature: string): FeatureUse | undefined =>
  placement?.features[feature]
