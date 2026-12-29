import { serverOnly } from './api'
import type { Model, PullFailure, Status } from './api'
import { progressWords } from './downloads'
import { bytes, partsWords } from './format'
import { SERVER_ACCESS } from './ServerAccess'

/**
 * What the Models window and the pickers say of a model, wherever it is: one of this computer's cache, or with a server,
 * one of the server's (the backend's ModelListing lists them in one shape). What differs is said here: a server's model
 * has no files here, may be downloading there or have failed to, and its size may not be known.
 */

/**
 * A model's state in the list, and its light: its download's, else whether it is loaded (here, or on `server`). One
 * `held` back where models run now (modelActions' heldReason: video on the shared server) is not available now.
 */
export function listState(m: Model, pending: boolean, server: string | null = null, held: string | null = null): { color: 'green' | 'amber' | 'off' | 'red'; words: string } {
  if (m.download?.state === 'failed') return { color: 'red', words: 'Download failed' }
  if (m.download?.state === 'downloading') {
    const f = m.download.progress?.fraction ?? -1
    return { color: 'amber', words: f >= 0 ? `Downloading ${Math.floor(f * 100)}%` : 'Downloading…' }
  }
  if (!m.available) return { color: 'red', words: 'Missing files' }
  if (held !== null && !m.loaded && !m.loading) return { color: 'off', words: NOT_AVAILABLE_NOW }
  if (m.loading || (pending && !m.loaded)) return { color: 'amber', words: 'Loading…' }
  if (m.inUse) return { color: 'green', words: 'Working' }
  if (m.loaded) return { color: 'green', words: m.stub ? 'Loaded (stub)' : 'Loaded' }
  return { color: 'off', words: server ? 'Not loaded' : 'In the cache' }
}

/**
 * What a model's detail says of it: its download, where it is (the server, and for a kind no window here runs, that
 * it is there for the server's other apps), or its files here.
 */
export function modelDetail(m: Model, server: string | null | undefined): string {
  if (m.download?.state === 'failed') return `Its download on ${server ?? 'the server'} failed${m.download.message ? `: ${m.download.message}` : ''}`
  if (m.download?.state === 'downloading') return m.download.progress ? progressWords(m.download.progress) : `Downloading to ${server ?? 'the server'}…`
  if (server) return (serverOnly(m.kind) ? `On ${server}, for its other apps` : `On ${server}`) + servedAs(m)
  return m.available ? partsWords(m.parts) : `Missing: ${m.parts.filter(p => !p.present).map(p => `${p.repo} ${p.file}`).join('; ')}`
}

/**
 * The reference a server serves a model as, after its title, when the title isn't it: a model outside the catalogue is
 * titled from its reference (fornax-studio#107), so the whole reference is still to be seen; so is a kept fine-tune, titled by the short
 * name it was given (fornax4j#980).
 */
export function servedAs(m: Pick<Model, 'id' | 'name'>): string {
  const colon = m.id.indexOf(':')
  const served = colon < 0 ? m.id : m.id.slice(colon + 1)
  // a catalogue id (`qwen3-0.6b`) is no reference: a catalogue set's title says it
  return served.includes('/') && served !== m.name ? ` · ${served}` : ''
}

/** What a list says of a model held back where models run now; its detail and the picker say why. */
export const NOT_AVAILABLE_NOW = 'Not available now'

/** Why a picker can't offer a model, pointing to the Models window. */
export function unavailableWords(m: Pick<Model, 'download'>): string {
  if (m.download?.state === 'downloading') return 'Still downloading: see Models'
  if (m.download?.state === 'failed') return 'Its download failed: see Models'
  return 'Missing files: see Models'
}

/** A model's size, or a dash where it isn't known (a server's model it doesn't size). */
export const sizeWords = (n: number): string => (n >= 0 ? bytes(n) : '—')

/**
 * Whether the server lists a model added by its reference ready to run (`<kind>:<reference>`, the server's spelling, case
 * aside, with `chat` for a kind the lookup couldn't tell): what Added by you counts as downloaded with a server. Not one
 * still downloading there, or whose download failed.
 */
export function readyOnServer(status: Pick<Status, 'models'> | null): (ref: string, kind?: string | null) => boolean {
  const ready = new Set((status?.models ?? []).filter(m => m.available).map(m => m.id.toLowerCase()))
  return (ref, kind) => ready.has(addedId(ref, kind ?? 'chat'))
}

/** A model added by reference as the server lists it by kind (`<kind>:<reference>`), lower-cased, as its ids are matched case aside. */
const addedId = (ref: string, kind: string): string => `${kind}:${ref}`.toLowerCase()

/**
 * Where the listed models are, to say so: the server's address with a server; "the server" for one set in Settings
 * that can't be used (no address to show, but still not this computer's cache); null for this computer's cache.
 */
export function listedOn(status: Pick<Status, 'server' | 'cacheRoot'> | null): string | null {
  return status?.server ?? (status && status.cacheRoot == null ? 'the server' : null)
}

/**
 * A server as the Models window's title bar says it (fornax-studio#236): its host and port, without the scheme, as
 * Worlds says its request there. Null for a server with no address ("the server" hosted, or one that isn't a URL).
 */
export function serverAddress(server: string | null): string | null {
  if (!server) return null
  try {
    return new URL(server).host || null
  } catch {
    return null
  }
}

/**
 * The status, when it lists where Get models downloads to (`server`, null for this computer's cache), else null: the
 * status is polled and the placement read apart, so across a switch one can be of the other place, and a server's listed
 * failures or models are not this computer's (fornax-studio#93).
 */
export function listedAt<S extends Pick<Status, 'server' | 'cacheRoot'>>(status: S | null, server: string | null): S | null {
  return listedOn(status) === server ? status : null
}

/** What a model picker says when it has nothing to offer: no models where they are listed, or that it is reading them. */
export function pickerEmpty(status: Pick<Status, 'server' | 'cacheRoot'> | null): string {
  const on = listedOn(status)
  return status ? (on ? `No models on ${on}` : 'No models in the cache') : 'Reading the models…'
}

/**
 * Why the server says a reference's last download failed, or null: what Added by you shows for one whose download
 * failed there through another client or an earlier visit. By the reference, case aside, under the kind its lookup said
 * or chat (until a server has the file, its name decides the kind it lists the download by), ranked as the server's own
 * rows are: none when a copy is ready or downloading, as the failure was of a download before it.
 */
export function listedFailure(status: Pick<Status, 'models' | 'server'> | null): (ref: string, kind?: string | null) => PullFailure | null {
  return (ref, kind) => {
    const ids = new Set([addedId(ref, 'chat'), addedId(ref, kind ?? 'chat')])
    const copies = (status?.models ?? []).filter(m => ids.has(m.id.toLowerCase()))
    if (copies.some(m => m.available || m.download?.state === 'downloading')) return null
    const failed = copies.map(m => m.download).find(d => d?.state === 'failed')
    if (failed?.state !== 'failed') return null
    if (failed.failure) return failed.failure
    // without the backend's failure: its code as the backend maps it, the words under the server's name, as its are
    return {
      id: ref,
      reason: failed.code === 'hub_access_denied' ? SERVER_ACCESS : 'SERVER',
      message: `The server${status?.server ? ` (${status.server})` : ''}: ${failed.message ?? `${ref}'s download failed`}`,
    }
  }
}
