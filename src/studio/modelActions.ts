import type { Model, Placement } from './api'

/**
 * What the Models window offers on each model: Load and Unload, and Pin and Unpin. Which ones depends on where models
 * run, as the backend's placement says (its `load` feature), never on whether Studio is hosted:
 * - here (`local`): Load and Unload, as before; nothing pins on this computer;
 * - on a server that loads on request (`server`): all four, hosted too. The host's server is the one Studio is meant to
 *   load models on: the person gets models there and loads them for the apps that use it;
 * - on a server older than its model routes (`off`), or one that can't load from here: none, and a line says why;
 * - hosted with no server (the host's Fornax4j server is off, or it has none): none, and a line says so.
 */
export interface ModelActions {
  /** Load and Unload. */
  readonly load: boolean
  /** Pin and Unpin: a server's alone. */
  readonly pin: boolean
  /** Said in place of the actions when there are none, or null to say nothing. */
  readonly note: string | null
}

const HERE: ModelActions = { load: true, pin: false, note: null }
const NONE: ModelActions = { load: false, pin: false, note: null }

/** Said hosted when the host gave Studio no Fornax4j server to load on: nothing loads on the host's computer. */
export const HOST_SERVER_OFF = 'The host’s Fornax4j server is off, so models can’t be loaded here. Turn it on in the host to load one.'

/**
 * The actions in a placement (`undefined` while it is read, null where it can't be: an older backend). Until it is
 * known, and with an older backend, they are as they were before placements said: here, Load and Unload, unless the list
 * is a server's (`server`) or Studio is hosted, whose loads an older backend refused.
 */
export function modelActions(placement: Placement | null | undefined, hosted: boolean, server: string | null): ModelActions {
  if (!placement) return hosted || server ? NONE : HERE
  const use = placement.features.load
  if (placement.placement === 'server') {
    if (use === 'server') return { load: true, pin: true, note: null }
    if (use === 'off') return { ...NONE, note: `${placement.server ?? 'The server'} manages its own models: it is older than the routes Studio loads them through.` }
    return NONE
  }
  // Hosted with no server, nothing runs here: the host didn't connect Studio to one, so the line says why there is no Load.
  if (hosted) return { ...NONE, note: HOST_SERVER_OFF }
  return use !== 'local' ? NONE : HERE
}

/**
 * How long an unpinned model stays loaded unused on the placement's server (fornax-studio#140), in words: `15 idle
 * minutes`, `30 idle seconds`, `2 idle hours`. Null where nothing is to be said: no server, a server that never unloads an
 * idle model (so Load says nothing of unloading), and one that doesn't say (so Load says what it said before).
 */
export function idleSpan(placement: Placement | null | undefined): string | null {
  const minutes = placement?.placement === 'server' ? placement.idleMinutes : null
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return null
  // Rounded before the unit is chosen, so 0.999 minutes is a minute and 59.99 an hour, not "60 idle seconds" or minutes.
  const secs = Math.max(1, Math.round(minutes * 60))
  if (secs < 60) return count(secs, 'idle second')
  const mins = Math.round(secs / 6) / 10
  return mins % 60 === 0 ? count(mins / 60, 'idle hour') : count(mins, 'idle minute')
}

const count = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`

/** The line under a server's models, from idleSpan: what Load does there and what Pin is for. */
export const idleLine = (span: string): string => `Unpinned, a model unloads after ${span}; pin one to keep it loaded.`

/**
 * Why a model can't be loaded or pinned now, or null when it can: one still downloading to the server, or whose
 * download failed there, has nothing to load yet; one of this computer's is missing files. Unloading and unpinning
 * aren't held back by it.
 */
export function loadReason(m: Model, server: string | null): string | null {
  if (m.download?.state === 'downloading') return `Still downloading to ${server ?? 'the server'}: load it once it is there`
  if (m.download?.state === 'failed') return 'Its download failed: get it again to load it'
  if (!m.available) return 'Some of its files aren’t here'
  return null
}
