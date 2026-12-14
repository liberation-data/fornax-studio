'use client'

import { RadioGroup } from '@liberation-data/desk/react'
import type { RadioOption } from '@liberation-data/desk/react'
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

/**
 * Each wall as Background offers it, with a thumbnail of its picture beside its name: each is a glow, not a scene, and
 * its name says so, so the choice shows what it gives (#286). A radio option's picture, as Desk's HIG §6 has a choice
 * between pictures (desk#263); the thumbnail is the picture's foot, where the glow is.
 */
export const WALL_CHOICES: readonly RadioOption<Wall>[] = [
  { value: 'embers', label: 'Ember glow', description: 'Soot, with a glow low down', picture: <img className="studio-wall-thumb" src="/walls/embers.webp" alt="" /> },
  { value: 'clay', label: 'Clay glow', description: 'Cream and clay, with a warm edge', picture: <img className="studio-wall-thumb" src="/walls/clay.webp" alt="" /> },
]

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
          { value: 'neutral', label: 'Neutral', description: 'Greys and a blue' },
        ]}
      />
      {offersWall(palette, onHostWallpaper) && <RadioGroup label="Background" value={wall} onChange={chooseWall} options={WALL_CHOICES} />}
    </>
  )
}
