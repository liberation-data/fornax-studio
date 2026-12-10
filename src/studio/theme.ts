import { COLOR_SCHEME_KEY } from '@liberation-data/desk'

/*
 * The palette: Fornax's colours or neutral ones (theme.css), the Palette row of Desk's Appearance. Light, dark or the
 * system's is Desk's (its scheme, kept as desk.scheme). The palette is kept in the browser's storage, put on the page before
 * its first paint by THEME_SCRIPT, and told to the desktop app with the scheme, for its own chrome (App.tsx).
 *
 * Before Desk had Appearance, Studio kept the scheme too, as `mode` beside the palette. migrateMode moves a kept one to Desk's
 * key, once, and THEME_SCRIPT does the same before the first paint. No React here: the page's layout, a server component, reads it.
 */
export const PALETTES = ['fornax', 'neutral'] as const
export type Palette = (typeof PALETTES)[number]
export const DEFAULT_PALETTE: Palette = 'fornax'
export const THEME_KEY = 'fornax-studio.theme'
/**
 * The picture behind the windows in Fornax's palette, standalone (theme.css; a host's wallpaper is drawn instead, and the
 * neutral palette has a plain wall): embers, the default, or clay (#153). Kept beside the palette, and put on the page as
 * data-wall the same way.
 */
export const WALLS = ['embers', 'clay'] as const
export type Wall = (typeof WALLS)[number]
export const DEFAULT_WALL: Wall = 'embers'
/** Where Desk keeps the scheme Appearance chose. */
export const SCHEME_KEY = COLOR_SCHEME_KEY

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
const local = (): Storage => window.localStorage

const kept = (storage: () => Pick<Storage, 'getItem'>): Record<string, unknown> => {
  const value = JSON.parse(storage().getItem(THEME_KEY) ?? '{}') as unknown
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** One choice kept (`palette`, `wall`), if it is one of those offered, else the default, as when it can't be read. */
function readChoice<T extends string>(name: string, offered: readonly T[], fallback: T, storage: () => Pick<Storage, 'getItem'>): T {
  try {
    const value = kept(storage)[name]
    return offered.find(o => o === value) ?? fallback
  } catch {
    return fallback
  }
}

/** The palette kept, or the default when it can't be read. */
export const readPalette = (storage: () => Pick<Storage, 'getItem'> = local): Palette => readChoice('palette', PALETTES, DEFAULT_PALETTE, storage)

/**
 * Moves the light or dark Studio kept before Desk had Appearance to Desk's key, unless Desk has one already, and takes it out
 * of Studio's, so it moves once. "Follow the system" is Desk's default, so it is only taken out.
 */
export function migrateMode(storage: () => Storage = local) {
  try {
    const theme = kept(storage)
    if (!('mode' in theme)) return
    if ((theme.mode === 'light' || theme.mode === 'dark') && storage().getItem(SCHEME_KEY) === null) storage().setItem(SCHEME_KEY, theme.mode)
    const { mode: _moved, ...rest } = theme
    storage().setItem(THEME_KEY, JSON.stringify(rest))
  } catch {
    // Nothing to move, or nowhere to keep it.
  }
}

type Root = Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>

/** The wall kept, or the default when it can't be read. */
export const readWall = (storage: () => Pick<Storage, 'getItem'> = local): Wall => readChoice('wall', WALLS, DEFAULT_WALL, storage)

/** Puts the wall on the page: data-wall for any but the default, as data-palette is. */
export function showWall(wall: Wall, root: Root = document.documentElement) {
  if (wall === DEFAULT_WALL) root.removeAttribute('data-wall')
  else root.setAttribute('data-wall', wall)
}

/** Puts the palette on the page. */
export function showPalette(palette: Palette, root: Root = document.documentElement) {
  if (palette === 'fornax') root.removeAttribute('data-palette')
  else root.setAttribute('data-palette', palette)
}

const listeners = new Set<() => void>()
let chosen: Palette | null = null
let chosenWall: Wall | null = null

/** Keeps one choice beside the others kept: a palette chosen keeps the wall, and the wall the palette. */
function keep(choice: { palette: Palette } | { wall: Wall }, storage: () => Storage = local) {
  try {
    let others: Record<string, unknown> = {}
    try {
      others = kept(storage)
    } catch {
      // What was kept can't be read: this choice starts it again.
    }
    storage().setItem(THEME_KEY, JSON.stringify({ ...others, ...choice }))
  } catch {
    // Chosen for this visit only.
  }
}

/** Chooses a palette: shown at once, kept, and told to whatever shows it. */
export function choosePalette(palette: Palette, storage: () => Storage = local) {
  chosen = palette
  showPalette(palette)
  keep({ palette }, storage)
  listeners.forEach(listener => listener())
}

/** Chooses the wall: shown at once, kept, and told to whatever shows it. */
export function chooseWall(wall: Wall, storage: () => Storage = local) {
  chosenWall = wall
  showWall(wall)
  keep({ wall }, storage)
  listeners.forEach(listener => listener())
}

/** The wall now: the one chosen on this page, else the one kept. */
export const currentWall = (): Wall => chosenWall ?? readWall()

/** Calls the listener whenever a palette or a wall is chosen; returns what stops it. For usePalette and useWall (Colours.tsx). */
export const subscribePalette = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** The palette now: the one chosen on this page, else the one kept. */
export const currentPalette = (): Palette => chosen ?? readPalette()

/** In the page's head, before anything paints and before Desk's COLOR_SCHEME_SCRIPT: what migrateMode, showPalette and showWall do. */
export const THEME_SCRIPT = `try{var k=${JSON.stringify(THEME_KEY)},t=JSON.parse(localStorage.getItem(k)||"{}");`
  + `if(t&&typeof t=="object"&&!Array.isArray(t)){`
  + `if("mode"in t){if((t.mode=="light"||t.mode=="dark")&&localStorage.getItem(${JSON.stringify(SCHEME_KEY)})===null)localStorage.setItem(${JSON.stringify(SCHEME_KEY)},t.mode);`
  + `delete t.mode;localStorage.setItem(k,JSON.stringify(t))}`
  + `if(t.palette=="neutral")document.documentElement.setAttribute("data-palette",t.palette);`
  + `if(t.wall==="clay")document.documentElement.setAttribute("data-wall",t.wall)}}catch(e){}`
