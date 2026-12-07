import { cancelPull, loadCatalogue, planPull } from './api'
import type { Catalogue, Placement, PullPlan } from './api'
import { bytes } from './format'
import { postStream } from './sse'
import type { StreamEvent } from './sse'

/**
 * Getting models, wherever they go: one download path for Get models, whose two sides are this computer's Hugging Face
 * cache and a Fornax4j server's disk. The backend sends a download where models run (its ModelDownloads) and streams the
 * same events from either, so the window draws one list and one sheet; what differs is said here: where the files go,
 * what is known before they do (the free disk here; on a server, it checks its own), and whether the Hub's token is
 * this computer's to give. A model is named as `fornax pull` names it: a catalogue id, or a Hugging Face reference
 * (`org/name[@revision][:TAG]`).
 */
export interface ModelDownloads {
  /** Where the files go: null for this computer's cache, else the server's URL. */
  readonly server: string | null
  /** Whether a Hugging Face token given here reaches the Hub: here yes; a server uses its own. */
  readonly hubToken: boolean
  /** The catalogue's sets, and the references being downloaded, to watch again. */
  catalogue(): Promise<Catalogue>
  plan(name: string): Promise<PullPlan>
  /** Starts the download, or watches the one under way, until it ends; aborting stops watching, not downloading. */
  start(name: string, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<void>
  cancel(name: string): Promise<{ cancelled: boolean }>
  /** What the sheet says before a download of this plan. */
  sizeWords(plan: PullPlan): string
  /** Whether there is no room for it, as far as is known here. */
  tooBig(plan: PullPlan): boolean
}

const common = {
  catalogue: loadCatalogue,
  plan: planPull,
  start: (name: string, onEvent: (e: StreamEvent) => void, signal: AbortSignal) => postStream('/api/models/pull', { id: name }, onEvent, signal),
  cancel: cancelPull,
}

/** This computer's cache: the free disk is known, and the Hub's token is this computer's. */
export const localDownloads: ModelDownloads = {
  ...common,
  server: null,
  hubToken: true,
  sizeWords: plan => `${bytes(plan.bytesToDownload)} to download, ${bytes(plan.freeBytes)} free.`,
  tooBig: plan => plan.bytesToDownload > plan.freeBytes,
}

/** A Fornax4j server's disk: it checks its own free disk before it downloads, with its own Hub token. */
export const serverDownloads = (server: string): ModelDownloads => ({
  ...common,
  server,
  hubToken: false,
  sizeWords: plan => plan.bytesTotal >= 0
    ? `${bytes(plan.bytesTotal)} to download to ${server}, which checks its free disk first.`
    : `It downloads to ${server}, which checks its free disk before it starts.`,
  tooBig: () => false,
})

/** What Get models is: on, with where its downloads go, or off, with the line that says why (null: say nothing). */
export type GetModelsMode = { readonly on: ModelDownloads } | { readonly off: string | null }

/** Said in place of Get models, hosted, where the host's server doesn't download on request. */
export const HOST_MANAGES = 'The host manages the models here.'

/**
 * Get models in a placement. Here, it is on, as it always was, unless hosted (a host's Studio has no computer of its own
 * to download to). With a server, it is on when the server downloads on request (the backend's `pull` feature is
 * `server`), and otherwise off with a line saying so: the host manages its models, or the server does. With no
 * placement (an older backend that doesn't say), it is as it was: on here, off hosted.
 */
export function getModelsIn(placement: Placement | null, hosted: boolean): GetModelsMode {
  const pull = placement?.features.pull
  if (placement?.placement === 'server' && pull === 'server') return { on: serverDownloads(placement.server ?? 'the server') }
  if (hosted) return { off: HOST_MANAGES }
  if (placement?.placement !== 'server') return { on: localDownloads }
  if (pull === 'off') return { off: `${placement.server ?? 'The server'} manages its own models: it doesn't download them on request.` }
  return { off: 'Getting models isn\'t supported with a Fornax4j server yet.' }
}
