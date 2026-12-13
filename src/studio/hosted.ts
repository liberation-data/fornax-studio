import { applyTheme, findDeskHost } from '@liberation-data/desk'
import type { DeskTheme } from '@liberation-data/desk'
import { useSyncExternalStore } from 'react'

/*
 * Studio as a workspace in a Desk host: the host draws one menu bar and dock for every app, wears one
 * theme, and starts Studio's server with the host's Fornax4j server to use, not one of its own (FORNAX_LOCAL=off). So hosted,
 * Studio is where the person gets models for that server and loads them: Models lists the server's models, loads, unloads
 * and pins them there when the server takes those requests (modelActions), and gets them to its disk when it downloads on
 * request (modelDownloads). Images, songs and transcripts are made there too, on the server's models (fornax-studio#143).
 * What belongs to the machine stays in the desktop app: the models' memory meters, and video, which no server makes. Unloading every model at once stays out of the menus too: the
 * host's other apps may be using them, so a model is unloaded by name, from its row.
 */

/** Whether this page runs in a Desk host: the host puts its bridge on the page before Studio's code runs. */
export const isHosted = (): boolean => typeof window !== 'undefined' && findDeskHost() !== null

/** The windows a hosted Studio has no place for (see above). */
export const HOSTED_HIDDEN: ReadonlySet<string> = new Set(['video', 'memory'])

/** Whether a window, a dock item or a menu item for `id` is shown: always unhosted, and hosted unless it is hidden there. */
export const shownWhen = (hosted: boolean) => (id: string): boolean => !hosted || !HOSTED_HIDDEN.has(id)

/** The line About adds, hosted, so nobody looks for what isn't there. */
export const HOSTED_NOTE = 'In this workspace, Studio works with the host’s Fornax4j server: it chats, inspects, makes images and songs and transcribes with the server’s models, loads, unloads and pins them there, and gets new ones when the server downloads them on request. Video and the models’ memory are in the desktop app.'

/**
 * Studio's own colours that follow the host's accent while its theme is worn (fornax-studio#188): inside a workspace
 * Studio's own accent (its palette's, theme.css) reads as a stray colour, so badges, tints and meters take the host's
 * accent as Desk's controls do. Studio's orange stays in its icon, and its wall's glow where the host shows no wallpaper.
 */
export const HOST_ACCENT_TOKENS: Readonly<Record<string, string>> = {
  '--studio-accent': 'var(--desk-accent)',
  '--studio-accent-soft': 'color-mix(in srgb, var(--desk-accent) 60%, var(--desk-surface))',
  '--studio-on-accent': 'var(--desk-on-accent)',
}

/**
 * Studio's destructive fill, from a host's danger colour while its theme is worn (#262). A host draws words in that colour
 * on its surface, so its surface is the words on the fill, white or dark as the host's mode needs; pressed, a step towards
 * its ink, which only widens that.
 */
export const HOST_DANGER_TOKENS: Readonly<Record<string, string>> = {
  '--studio-danger': 'var(--desk-bad)',
  '--studio-danger-pressed': 'color-mix(in srgb, var(--desk-bad) 88%, var(--desk-ink))',
  '--studio-on-danger': 'var(--desk-surface)',
}

/** The root's attribute that says the host gave a wallpaper: Studio's own wall is then not drawn over it (theme.css). */
export const HOST_WALLPAPER = 'data-host-wallpaper'

/**
 * The root's attribute Desk (0.62.0 on) sets while the host draws the wallpaper itself, under every app: Studio's wall
 * isn't drawn over that either (theme.css), though the theme it wears may have no wallpaper of its own.
 */
export const HOST_DRAWS_WALLPAPER = 'data-host-draws-wallpaper'

/** Whether a host's wallpaper shows under Studio: its theme's (HOST_WALLPAPER), or one the host draws itself. */
export const onHostWallpaper = (root: Element): boolean => root.hasAttribute(HOST_WALLPAPER) || root.hasAttribute(HOST_DRAWS_WALLPAPER)

const watchRoot = (changed: () => void) => {
  const watcher = new MutationObserver(changed)
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: [HOST_WALLPAPER, HOST_DRAWS_WALLPAPER] })
  return () => watcher.disconnect()
}

/**
 * onHostWallpaper for the page's root, as it changes: the theme and the host's drawing come and go while Studio runs.
 * False where there is no page (a static render).
 */
export const useOnHostWallpaper = (): boolean =>
  useSyncExternalStore(watchRoot, () => onHostWallpaper(document.documentElement), () => false)

/**
 * The host's theme, worn whole: light or dark, the look and every token, its accent included, which Studio's own
 * colours follow (HOST_ACCENT_TOKENS) where the host gives one. Where it has a wallpaper (its own, or a `--desk-wallpaper` token), the root says so, and the desk shows it in place of
 * Studio's fornax wall.
 */
export function wearHostTheme(theme: DeskTheme, root?: HTMLElement): void {
  const tokens = theme.tokens ?? {}
  applyTheme(theme, root)
  const on = root ?? document.documentElement
  // Without a host accent, Desk's is Studio's (theme.css), so Studio's own colours stay as they are.
  const accent = Boolean(tokens['--desk-accent']?.trim())
  for (const [name, value] of Object.entries(HOST_ACCENT_TOKENS)) {
    if (accent) on.style.setProperty(name, value)
    else on.style.removeProperty(name)
  }
  // Studio's badge is its accent, now the host's, so its ink is the accent's unless the host gives a badge of its own.
  // A host's badge ink without its badge is for a badge Studio does not wear, so the accent's ink wins over it.
  if (accent && !tokens['--desk-badge']?.trim()) on.style.setProperty('--desk-badge-ink', 'var(--desk-on-accent)')
  else if (!tokens['--desk-badge-ink']?.trim()) on.style.removeProperty('--desk-badge-ink')
  // A destructive button is filled in the host's own danger colour where it gives one, else Studio's red (#262).
  if (tokens['--desk-bad']?.trim()) for (const [name, value] of Object.entries(HOST_DANGER_TOKENS)) on.style.setProperty(name, value)
  else for (const name of Object.keys(HOST_DANGER_TOKENS)) on.style.removeProperty(name)
  // An empty one draws nothing, so Studio's wall stays; Desk lets the wallpaper field win over the token.
  if ((theme.wallpaper ?? tokens['--desk-wallpaper'])?.trim()) on.setAttribute(HOST_WALLPAPER, '')
  else on.removeAttribute(HOST_WALLPAPER)
}

/** The bridge's one-time login token, which Desk's `DeskHostBridge` doesn't declare: the host adds it. */
interface TokenBridge {
  token?(): string | null | Promise<string | null>
}

export type SignIn = 'signed in' | 'no token' | 'refused'

/**
 * Trades the host's one-time login token for Studio's session cookie (POST /desk/session, desk-server.cjs). Every /api call
 * needs that cookie when hosted, so the page signs in before it asks for anything. The host gives the token once a page:
 * a second call gets none.
 */
export async function signIn(bridge: unknown = findDeskHost(), post: typeof fetch = fetch): Promise<SignIn> {
  // A bridge that fails to give a token is refused like a backend that says no, so the page never waits on it for ever.
  let token
  try {
    token = await (bridge as TokenBridge | null)?.token?.()
  } catch {
    return 'refused'
  }
  if (typeof token !== 'string' || token === '') return 'no token'
  try {
    const response = await post('/desk/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
    return response.ok ? 'signed in' : 'refused'
  } catch {
    return 'refused'
  }
}
