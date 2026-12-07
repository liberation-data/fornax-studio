import { applyTheme, findDeskHost } from '@liberation-data/desk'
import type { DeskTheme } from '@liberation-data/desk'

/*
 * Studio as a workspace in a Desk host: the host draws one menu bar and dock for every app, wears one
 * theme, and starts Studio's server with the host's Fornax4j server to use, not one of its own (FORNAX_LOCAL=off). So hosted,
 * Studio shows the work that server does for it and leaves out what belongs to the machine: the models' memory, loading
 * and unloading them (another app may be using them), and the long renders (song, video) that would want the whole GPU.
 * They stay in the desktop app. Getting models is the server's: shown when it downloads on request, else a line says the
 * host manages them (modelDownloads).
 */

/** Whether this page runs in a Desk host: the host puts its bridge on the page before Studio's code runs. */
export const isHosted = (): boolean => typeof window !== 'undefined' && findDeskHost() !== null

/** The windows a hosted Studio has no place for (see above). */
export const HOSTED_HIDDEN: ReadonlySet<string> = new Set(['song', 'video', 'memory'])

/** Whether a window, a dock item or a menu item for `id` is shown: always unhosted, and hosted unless it is hidden there. */
export const shownWhen = (hosted: boolean) => (id: string): boolean => !hosted || !HOSTED_HIDDEN.has(id)

/** The line About adds, hosted, so nobody looks for what isn't there. */
export const HOSTED_NOTE = 'In this workspace, Studio runs on the host’s Fornax4j server: chat, images, inspect and transcribe, and getting models when the server downloads them on request. Songs, video and the models’ memory are in the desktop app.'

/** Desk's tokens that are Studio's own accent, kept when the host's theme is worn. */
const OWN_TOKENS = new Set(['--desk-accent', '--desk-on-accent'])

/** The host's theme, worn with Studio's own accent: light or dark, the look and every other token are the host's. */
export function wearHostTheme(theme: DeskTheme, root?: HTMLElement): void {
  const tokens = Object.fromEntries(Object.entries(theme.tokens ?? {}).filter(([name]) => !OWN_TOKENS.has(name)))
  applyTheme({ ...theme, tokens }, root)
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
