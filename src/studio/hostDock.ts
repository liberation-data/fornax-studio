import { THEME_CHANGE } from '@liberation-data/desk'
import type { DockEntry } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import { DOCK_ICONS } from './dockIcons'
import type { DockIcon } from './dockIcons'

/** The picture's side in pixels: a dock tile's glyph at about twice its size, so it stays sharp on a dense screen. */
export const DOCK_IMAGE_SIZE = 64

/**
 * One glyph as standalone SVG, stroked in [ink] on nothing: the host draws its own tile (Desk's `--desk-dock-icon`) behind
 * it, as it does for every hosted app, so Studio's dock belongs to the host rather than being a row of orange tiles (#165).
 */
export const glyphSvg = (path: string, ink: string, size = DOCK_IMAGE_SIZE): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`

/** Hosted, each item with its glyph's picture, or with none until it is drawn (the host shows the label's letter meanwhile). */
export const withHostImages = (entries: readonly DockEntry[], images: Readonly<Partial<Record<string, string>>>): DockEntry[] =>
  entries.map(entry => {
    if (entry.type !== 'item') return entry
    const { image: _drop, ...rest } = entry
    const image = images[entry.id]
    return image ? { ...rest, image } : rest
  })

/**
 * The ink a host's dock draws a glyph in, as the theme and look Studio wears (the host's) resolve it: read from a hidden
 * dock item, since the GNOME look's dock is dark in either theme and the others follow the scheme.
 */
function dockInk(): string {
  const dock = document.createElement('div')
  dock.className = 'desk-dock'
  dock.setAttribute('aria-hidden', 'true')
  dock.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;left:-9999px;top:0'
  const item = document.createElement('span')
  item.className = 'desk-dock-item'
  dock.append(item)
  document.body.append(dock)
  const ink = getComputedStyle(item).color
  dock.remove()
  return ink
}

/** [svg] drawn into a PNG `data:` URI, the kind of picture a host takes (never SVG); null if it will not draw. */
function rasterize(svg: string, size = DOCK_IMAGE_SIZE): Promise<string | null> {
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const context = canvas.getContext('2d')
      if (!context) return resolve(null)
      context.drawImage(image, 0, 0, size, size)
      resolve(canvas.toDataURL('image/png'))
    }
    image.onerror = () => {
      console.warn('Studio could not draw a dock glyph for the host; it shows the label’s letter instead')
      resolve(null)
    }
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

/** Every glyph's picture in [ink], by dock item id. */
async function drawGlyphs(ink: string): Promise<Partial<Record<DockIcon, string>>> {
  const drawn = await Promise.all(
    (Object.entries(DOCK_ICONS) as [DockIcon, string][]).map(async ([id, path]) => [id, await rasterize(glyphSvg(path, ink))] as const),
  )
  return Object.fromEntries(drawn.filter(([, image]) => image !== null))
}

/** Hosted, the dock's glyph pictures in the host's dock ink, drawn again when the theme or look changes; standalone, none. */
export function useHostDockImages(hosted: boolean): Partial<Record<string, string>> {
  const [images, setImages] = useState<Partial<Record<string, string>>>({})
  useEffect(() => {
    if (!hosted) return
    let current = true
    let drawnInk: string | null = null
    const draw = () => {
      const ink = dockInk()
      if (ink === drawnInk) return
      drawnInk = ink
      void drawGlyphs(ink).then(drawn => { if (current) setImages(drawn) })
    }
    draw()
    document.addEventListener(THEME_CHANGE, draw)
    return () => {
      current = false
      document.removeEventListener(THEME_CHANGE, draw)
    }
  }, [hosted])
  return images
}
