import type { CatalogueSet, PullFailure, PullProgress } from './api'
import type { AddedModel } from './addedModels'
import { bytes } from './format'

/** A rate in words: "38 MB/s". */
export function byteRate(bytesPerSecond: number): string {
  return `${bytes(bytesPerSecond)}/s`
}

/** Time left in words: "45 s", "3 min", "1 h 20 min". */
export function timeLeft(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60), m = minutes % 60
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** A download's progress in words: "1.2 GB of 4.5 GB · 38 MB/s · 2 min left", or what it is doing before bytes arrive. */
export function progressWords(p: PullProgress): string {
  if (p.phase === 'CHECKING') return `Checking ${p.file}…`
  if (p.phase === 'WAITING') return `Waiting for another download of ${p.file}…`
  const parts = [p.setBytesTotal >= 0 ? `${bytes(p.setBytesDone)} of ${bytes(p.setBytesTotal)}` : bytes(p.setBytesDone)]
  if (p.bytesPerSecond > 0) parts.push(byteRate(p.bytesPerSecond))
  if (p.etaSeconds != null && p.fraction < 1) parts.push(`${timeLeft(p.etaSeconds)} left`)
  return parts.join(' · ')
}

/** What a catalogue row says of a set, and its light. */
export function setState(s: CatalogueSet, progress: PullProgress | null): { color: 'green' | 'amber' | 'off'; words: string } {
  if (s.downloading || progress) {
    const f = progress?.fraction ?? -1
    return { color: 'amber', words: f >= 0 ? `Downloading ${Math.floor(f * 100)}%` : 'Downloading…' }
  }
  if (s.state === 'PRESENT') return { color: 'green', words: 'Downloaded' }
  if (s.state === 'PARTIAL') return { color: 'amber', words: 'Part downloaded' }
  return { color: 'off', words: 'Not downloaded' }
}

/** The kinds the studio has a window for, in the order the list shows them; the others, speech and embedding, are for apps. */
export const STUDIO_KINDS: readonly CatalogueSet['kind'][] = ['chat', 'vision', 'transcription', 'image', 'song', 'video']

/** Every kind a set can be, in the order the list shows them: Studio's own, then speech and embedding, which only apps use. */
const SET_ORDER: readonly CatalogueSet['kind'][] = ['chat', 'vision', 'transcription', 'image', 'song', 'speech', 'embedding', 'video']

/**
 * The sets the studio offers to get, in its kinds' order: those not all on disk, and those downloading. `keep` names sets
 * to list even when on disk (one this window just finished getting, so its row says Downloaded rather than vanishing).
 * Here, only the kinds Studio has a window for, and a transcription set without the studio's id among its aliases is an
 * older backend's, which can't run it, so it isn't offered. With a server (`onServer`), every set the backend offers:
 * since fornax4j#573 those are what the server downloads and runs, for Studio or for its other apps (fornax-studio#147).
 */
export function offered(sets: readonly CatalogueSet[], keep: ReadonlySet<string> = new Set(), onServer = false): CatalogueSet[] {
  return sets.filter(s => (onServer || (STUDIO_KINDS.includes(s.kind)
    && (s.kind !== 'transcription' || s.aliases.some(a => a.startsWith('transcription:'))))) && (s.state !== 'PRESENT' || s.downloading || keep.has(s.id)))
    .sort((a, b) => SET_ORDER.indexOf(a.kind) - SET_ORDER.indexOf(b.kind))
}

/** What the list says with no rows: that it is still reading, that it couldn't, or that everything is on disk. */
export function catalogueEmpty(sets: readonly CatalogueSet[] | null, problem: string | null): string {
  if (problem) return `Couldn't read Fornax4j's catalogue: ${problem}`
  return sets ? 'Every model Fornax4j knows by name is downloaded.' : 'Reading the catalogue…'
}

/**
 * Takes only the answer to the latest of a series of requests: one asked earlier that answers after a later one was asked
 * is dropped, as is its failure.
 */
export function latest() {
  let asked = 0
  return <T>(answer: Promise<T>, take: (value: T) => void, fail: (error: unknown) => void): void => {
    const mine = ++asked
    answer.then(v => { if (mine === asked) take(v) }, (e: unknown) => { if (mine === asked) fail(e) })
  }
}

/**
 * The Hub's refusal to show in the sheet, with the terms and the token: the size's, or the last download's, as a gated
 * repo's size may be given to anyone. Null until it refuses: a gated set needs neither from someone who has accepted its
 * terms and is logged in with hf.
 */
export const refusal = (planned: PullFailure | null, lastDownload: PullFailure | null | undefined): PullFailure | null =>
  [planned ?? lastDownload].find(f => f != null && isRefusal(f)) ?? null

/**
 * The reason the backend gives when Hugging Face refuses the token sent for a repo whose public card says it isn't gated:
 * the token is mistyped, expired or revoked, and is to be replaced or forgotten. There are no terms to accept.
 */
export const TOKEN_REFUSED = 'TOKEN_REFUSED'

/** Whether a failure is the Hub's refusal that a token answers: a gated repo's, or the token's own. */
const isRefusal = (f: PullFailure): boolean => f.reason === 'ACCESS_DENIED' || f.reason === TOKEN_REFUSED

/**
 * Where the terms are, beside a refusal and its token: the refusal's, else the set's when it is gated. None for a token
 * refused for a repo that needs none: there are no terms to accept.
 */
export const refusalTerms = (refused: PullFailure | null, setTerms: string | null): string | null =>
  refused?.reason === TOKEN_REFUSED ? null : refused?.termsUrl ?? setTerms

/** The failures left once the token has changed: the Hub's refusals, of any set, were of the token before. */
export const withoutRefusals = (failures: Record<string, PullFailure>): Record<string, PullFailure> =>
  Object.fromEntries(Object.entries(failures).filter(([, f]) => !isRefusal(f)))

/**
 * Why a set's download failed, or null: none while this page pulls it or it downloads, nor once it is all there (got by
 * another client since); else this page's own pull's failure, else, with a server, the one the server lists for it
 * (whoever started that download, and before this page opened).
 */
export function setFailure(set: Pick<CatalogueSet, 'failure' | 'downloading' | 'state'>, own: PullFailure | undefined,
  pulling = false): PullFailure | null {
  if (set.state === 'PRESENT') return null
  if (pulling) return own ?? null
  return own ?? (set.downloading ? null : set.failure ?? null)
}

/**
 * A set's State cell: Failed (red) when {@link setFailure} says it failed and nothing is coming; Downloading… while this
 * page has asked for it and no progress has come yet; else {@link setState}.
 */
export function setStateShown(set: CatalogueSet, progress: PullProgress | null, own: PullFailure | undefined, pulling: boolean) {
  if (!progress && setFailure(set, own, pulling)) return { color: 'red' as const, words: 'Failed' }
  return setState(pulling && set.state !== 'PRESENT' ? { ...set, downloading: true } : set, progress)
}

/**
 * Why an added reference's download failed, or null, as {@link setFailure} says it for a set: none once it is
 * downloaded or while this page pulls it (but this pull's own); else this page's own pull's failure, else the server's.
 */
export function addedFailure(own: PullFailure | undefined, listed: PullFailure | null, pulling: boolean,
  downloaded: boolean): PullFailure | null {
  if (downloaded) return null
  return own ?? (pulling ? null : listed)
}

/**
 * Each added reference's failure, by reference, as {@link addedFailure} says it: the server's listed one isn't said for
 * a reference in `ended` (its pull here ended since the status was read: the failure was of the download before).
 */
export function addedFailuresOf(added: readonly AddedModel[], on: {
  failures: Readonly<Record<string, PullFailure>>
  failedOnServer: (ref: string, kind: string | null) => PullFailure | null
  ended: ReadonlySet<string>
  pulling: ReadonlySet<string>
  downloaded: (m: AddedModel) => boolean
}): Record<string, PullFailure> {
  return Object.fromEntries(added.flatMap(m => {
    const f = addedFailure(on.failures[m.ref], on.ended.has(m.ref) ? null : on.failedOnServer(m.ref, m.kind), on.pulling.has(m.ref), on.downloaded(m))
    return f ? [[m.ref, f]] : []
  }))
}
