'use client'

import { RadioGroup } from '@liberation-data/desk/react'
import { useSyncExternalStore } from 'react'
import { useOnHostWallpaper } from './hosted'
import { choosePalette, chooseWall, currentPalette, currentWall, DEFAULT_PALETTE, DEFAULT_WALL, subscribePalette } from './theme'
import type { Palette, Wall } from './theme'

/** The palette, kept current. */
export const usePalette = (): Palette => useSyncExternalStore(subscribePalette, currentPalette, () => DEFAULT_PALETTE)

/** The wall, kept current. */
export const useWall = (): Wall => useSyncExternalStore(subscribePalette, currentWall, () => DEFAULT_WALL)

/**
 * Whether Appearance offers a choice of wall: only where it is drawn, which is Fornax's palette (the neutral one has a
 * plain wall) with no host's wallpaper over it (#153).
 */
export const offersWall = (palette: Palette, onHostWallpaper: boolean): boolean => palette === 'fornax' && !onHostWallpaper

/** The Palette and Background rows of Settings' Appearance, after Desk's colour scheme. Each applies at once and is kept. */
export function Colours() {
  const palette = usePalette()
  const wall = useWall()
  const onHostWallpaper = useOnHostWallpaper()
  return (
    <>
      <RadioGroup
        label="Palette"
        value={palette}
        onChange={choosePalette}
        options={[
          { value: 'fornax', label: 'Fornax', description: 'Fired clay, ember and soot' },
          { value: 'neutral', label: 'Neutral', description: 'Greys, on a plain wall' },
        ]}
      />
      {offersWall(palette, onHostWallpaper) && (
        <RadioGroup
          label="Background"
          value={wall}
          onChange={chooseWall}
          options={[
            { value: 'embers', label: 'Embers', description: 'Soot, with a glow low down' },
            { value: 'clay', label: 'Clay', description: 'Cream and clay, with a warm edge' },
          ]}
        />
      )}
    </>
  )
}
