/*
 * The theme: light, dark or the system's, in Fornax's colours or neutral ones (theme.css). It is kept in the browser's
 * storage, put on the page before its first paint by THEME_SCRIPT, and told to the desktop app for its own chrome.
 */

export const MODES = ['system', 'light', 'dark'] as const
export const PALETTES = ['fornax', 'neutral'] as const
export type Mode = (typeof MODES)[number]
export type Palette = (typeof PALETTES)[number]
export interface Theme {
  readonly mode: Mode
  readonly palette: Palette
}

export const DEFAULT_THEME: Theme = { mode: 'system', palette: 'fornax' }
export const THEME_KEY = 'fornax-studio.theme'

/** The theme kept, or the default for whatever of it can't be read. */
export function readTheme(storage: () => Pick<Storage, 'getItem'> = () => window.localStorage): Theme {
  try {
    const kept = JSON.parse(storage().getItem(THEME_KEY) ?? '{}') as Partial<Theme> | null
    return {
      mode: MODES.find(m => m === kept?.mode) ?? DEFAULT_THEME.mode,
      palette: PALETTES.find(p => p === kept?.palette) ?? DEFAULT_THEME.palette,
    }
  } catch {
    return DEFAULT_THEME
  }
}

type Root = Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>

/** Puts the theme on the page. The system's light or dark is the sheet's own media query, so it follows a change of it. */
export function showTheme({ mode, palette }: Theme, root: Root = document.documentElement) {
  if (mode === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', mode)
  if (palette === 'fornax') root.removeAttribute('data-palette')
  else root.setAttribute('data-palette', palette)
}

/** Chooses a theme: shown at once, and kept. */
export function chooseTheme(theme: Theme) {
  showTheme(theme)
  try {
    window.localStorage.setItem(THEME_KEY, JSON.stringify(theme))
  } catch {
    // Chosen for this visit only.
  }
  window.studioNative?.setTheme?.(theme)
}

/** In the page's head, before anything paints: what readTheme and showTheme do, with no module to wait for. */
export const THEME_SCRIPT = `try{var t=JSON.parse(localStorage.getItem(${JSON.stringify(THEME_KEY)})||"{}")||{},r=document.documentElement;`
  + `if(t.mode=="light"||t.mode=="dark")r.setAttribute("data-theme",t.mode);`
  + `if(t.palette=="neutral")r.setAttribute("data-palette",t.palette)}catch(e){}`
