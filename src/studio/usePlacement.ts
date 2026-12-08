import { useEffect, useState } from 'react'
import { loadPlacement } from './api'
import type { FeatureUse, Placement } from './api'

/** The backend's placement, read once as a window opens: undefined until it answers, null if it can't (an older backend). */
export function usePlacement(): Placement | null | undefined {
  const [placement, setPlacement] = useState<Placement | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadPlacement().then(p => live && setPlacement(p), () => live && setPlacement(null))
    return () => { live = false }
  }, [])
  return placement
}

/** Where `feature` runs, as the placement says; undefined until it answers, or when it doesn't say (an older backend). */
export const featureUse = (placement: Placement | null | undefined, feature: string): FeatureUse | undefined =>
  placement?.features[feature]
