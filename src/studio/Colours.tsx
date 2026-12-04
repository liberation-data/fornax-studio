'use client'

import { RadioGroup } from '@liberation-data/desk/react'
import { useSyncExternalStore } from 'react'
import { choosePalette, currentPalette, DEFAULT_PALETTE, subscribePalette } from './theme'
import type { Palette } from './theme'

/** The palette, kept current. */
export const usePalette = (): Palette => useSyncExternalStore(subscribePalette, currentPalette, () => DEFAULT_PALETTE)

/** The Palette row of Settings' Appearance, after Desk's colour scheme: Fornax's colours or neutral ones. It applies at once and is kept. */
export function Colours() {
  return (
    <RadioGroup
      label="Palette"
      value={usePalette()}
      onChange={choosePalette}
      options={[
        { value: 'fornax', label: 'Fornax', description: 'Fired clay, ember and soot' },
        { value: 'neutral', label: 'Neutral', description: 'Greys and a blue' },
      ]}
    />
  )
}
