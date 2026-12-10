import { Led } from '@liberation-data/desk/react'
import type { Tab } from '@liberation-data/desk/react'
import type { ReactNode } from 'react'
import { PULSE } from './downloads'

/**
 * The Models window's two tabs (#213, as Jasper decided): the models installed (in this computer's cache, or on the
 * server), and the models to get. Get models is the second, and only where models can be got; elsewhere the window is
 * the installed models alone, without a tab row.
 */
export type ModelsView = 'installed' | 'get'

/**
 * The models the Installed tab lists (#213): this computer's whose files are all there, as the status also lists the
 * catalogue's image, song, video, vision and transcription presets with none or some of their files, which Get models
 * offers to get or resume. A server's are what it has and what it is getting, with that download's state, as it lists
 * them; not one it lists with files missing and no download. A model loaded or loading stays, whatever its files, so it
 * can still be unloaded. The pickers read the status whole, and offer only those available.
 */
export function installedOf<M extends { readonly available: boolean; readonly loaded: boolean; readonly loading: boolean; readonly download?: unknown }>(
  models: readonly M[], server: boolean): M[] {
  return models.filter(m => m.available || m.loaded || m.loading || (server && m.download != null))
}

/**
 * The tab chosen when the window opens: Installed, unless nothing is installed and there are models to get (the status
 * read, with no model installed in it: `models` is installedOf's). Until the status is read, Installed.
 */
export function defaultView(models: readonly unknown[] | null, getting: boolean): ModelsView {
  return getting && models !== null && models.length === 0 ? 'get' : 'installed'
}

/** A tab's count of what a search matches on it, said as a count of matches. */
const matchesBadge = (n: number): ReactNode => <>{n}<span className="studio-sr"> {n === 1 ? 'match' : 'matches'}</span></>

/** Get models' badge while downloads are under way: a pulsing amber light and how many, said as downloading. */
const downloadingBadge = (n: number): ReactNode => <><Led color="amber" className={PULSE} />{n}<span className="studio-sr"> downloading</span></>

/**
 * The tabs, Installed first ("On server" with a server). While a search is on, the tab not chosen says how many of its
 * models match, so a match there isn't missed; Get models otherwise says how many downloads are under way.
 */
export function modelsTabs({ server, view, searching, installedMatches, getMatches, downloading }: {
  /** Whether the models are a server's. */
  server: boolean
  view: ModelsView
  searching: boolean
  installedMatches: number
  /** Null until the catalogue is read. */
  getMatches: number | null
  downloading: number
}): Tab<ModelsView>[] {
  const installedBadge = searching && view !== 'installed' ? matchesBadge(installedMatches) : undefined
  const getBadge = searching && view !== 'get' && getMatches !== null ? matchesBadge(getMatches)
    : downloading > 0 ? downloadingBadge(downloading) : undefined
  return [
    { value: 'installed', label: server ? 'On server' : 'Installed', badge: installedBadge },
    { value: 'get', label: 'Get models', badge: getBadge },
  ]
}
