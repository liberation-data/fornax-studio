/** What the studio's page asks of Fornax's backend, through the studio's own server (/api/* is passed on as it is). */

import type { Anatomy } from './anatomyLayout'
import type { FinetuneAsk, FinetuneFound } from './finetuneChoices'

/**
 * A model's kind. An `embedding`, `speech`, `stems` or `rerank` model is only ever a server's (SERVER_ONLY): listed to load,
 * unload and pin there for its other clients, as no window here runs one.
 */
export type Kind = 'chat' | 'image' | 'song' | 'video' | 'vision' | 'transcription' | 'embedding' | 'speech' | 'stems' | 'rerank'

/** The kinds only a server lists, for its other clients: no window here picks or runs one. */
export const SERVER_ONLY = ['embedding', 'speech', 'stems', 'rerank'] as const

/** The kinds a window picks a model of and runs: every kind but the server-only ones. */
export type PickedKind = Exclude<Kind, (typeof SERVER_ONLY)[number]>

/** Whether a model of this kind is only a server's, for its other clients (SERVER_ONLY). */
export const serverOnly = (kind: string): boolean => (SERVER_ONLY as readonly string[]).includes(kind)

export interface Part {
  role: string
  repo: string
  file: string
  present: boolean
}

/** A language a model's prompt can name, as its `languages` default lists them (LFM3-Audio's, fornax4j#660). */
export interface LanguageChoice {
  code: string
  name: string
}

export interface Model {
  id: string
  kind: Kind
  name: string
  engine: string
  available: boolean
  sizeBytes: number
  parts: Part[]
  defaults: Record<string, number | string | boolean | readonly LanguageChoice[]>
  loaded: boolean
  inUse: boolean
  loading: boolean
  lastUsed: string | null
  loadSeconds: number | null
  /** Answered by a stub in this backend: nothing is loaded and nothing real is made. */
  stub: boolean
  /** Where the weights' license limits what may be done with what they make (YuE2's CC BY-NC 4.0), in words. */
  license: string | null
  /** With a server, whether it is pinned there: kept loaded until it is unpinned or unloaded. Absent for this computer's models. */
  pinned?: boolean
  /**
   * What it does, as `/v1/models` spells it ("chat", "tools", "thinking", "vision", "image_edit", …); absent from an older
   * backend. The Models window's Tools segment holds those with "tools".
   */
  capabilities?: string[]
  /**
   * With a server, what it holds of the server's memory while loading or loaded, KV cache included: more than its
   * files (`sizeBytes`) for a language model. 0 when it holds nothing, and from a server that doesn't say. Absent for
   * this computer's models.
   */
  residentBytes?: number
  /**
   * With a server, its download, when it has one to say: under way (with its progress while Studio follows it, else
   * null), or failed, with the server's code and words. Neither is available. Absent for this computer's models.
   */
  download?: ModelDownload | null
  /** Whether a load or pin may choose its context size (a chat or vision model's); absent from an older backend. */
  takesContext?: boolean
  /** The context it is loaded or loading with, else what a load without a size would give, in tokens; null where unknown. */
  contextLength?: number | null
  /** The longest context it was trained for, in tokens; null where unknown. */
  maxContextLength?: number | null
}

/**
 * What loading a model with one context size would take, and whether it would fit now: `availableBytes` is what is
 * free of the whole budget (`budgetBytes`) for it, counting it unloaded; `memoryBytes` is -1 where it can't be told, and
 * `reason` says why it won't fit.
 */
export interface ContextEstimate {
  contextLength: number
  memoryBytes: number
  fits: boolean
  budgetBytes: number
  availableBytes: number
  /** Why it wouldn't fit; for a pin weighed as one (weighedFor), over the server's pin cap too. */
  reason: 'context_too_large' | 'insufficient_memory' | 'pin_cap_exceeded' | null
  /**
   * Whether a pin with the size would be let in now: the load's check and the server's pin cap. Absent from a backend or
   * server older than it (or null), where a pin is weighed as a load is.
   */
  pinFits?: boolean | null
  /** Why a pin wouldn't be: as `reason`, or over the server's pin cap. */
  pinReason?: 'context_too_large' | 'insufficient_memory' | 'pin_cap_exceeded' | null
  /** The server's cap on what its pins hold, and what the other pinned models hold of it. */
  pinCapBytes?: number
  pinnedBytes?: number
}

export type ModelDownload =
  | { state: 'downloading'; progress: PullProgress | null }
  /** `failure`: the same, as a download's error event says it (its reason, the words naming the server). */
  | { state: 'failed'; code: string | null; message: string | null; failure?: PullFailure }

export interface GpuMemory {
  card: string
  vramUsed: number | null
  vramTotal: number | null
  gttUsed: number | null
  gttTotal: number | null
}

/**
 * The models and this computer's memory. With a server (`server`), the models are the server's, as it lists them, and
 * `cacheRoot` is null; `problem` says why a server listed nothing, when it couldn't be asked.
 */
export interface Status {
  cacheRoot: string | null
  server?: string | null
  problem?: string | null
  budgetBytes: number
  loadedBytes: number
  gpu: GpuMemory[]
  stubs: Kind[]
  models: Model[]
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`)
  return body
}

/** The status, given up on after 15 s: the poll asks again only once this settles, so it always does. */
export const loadStatus = (): Promise<Status> =>
  fetch('/api/models', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then(r => json<Status>(r))

/**
 * What Studio keeps about a model, shared by every kind of it (the Models list's row): the summary of its Hugging Face
 * card, kept once fetched so it reads offline; the person's notes; and how it has been used here (the backend's GET
 * /api/models/about, fornax4j#678).
 */
export interface ModelAbout {
  key: string
  description: { text: string; repo: string; url: string } | null
  /** Why there is no description yet: the card couldn't be read (offline, refused); asked again next time. */
  descriptionProblem: string | null
  notes: string
  usage: { uses: number; lastUsed: string; tokensPerSecond: number | null; firstTokenSeconds: number | null } | null
}

/** What Studio keeps about a model, or null from a backend older than it (a 404). */
export const loadModelAbout = async (id: string, signal?: AbortSignal): Promise<ModelAbout | null> => {
  const res = await fetch(`/api/models/about?id=${encodeURIComponent(id)}`, { cache: 'no-store', signal })
  return res.status === 404 ? null : json<ModelAbout>(res)
}

/**
 * A model's anatomy, its parts and what feeds what (GET /api/models/anatomy, fornax4j#899), or null from a backend older
 * than it (a 404 with no error said). A model the backend doesn't know is a 404 too, with its error, which is thrown.
 */
export const loadAnatomy = async (id: string, signal?: AbortSignal): Promise<Anatomy | null> => {
  const res = await fetch(`/api/models/anatomy?id=${encodeURIComponent(id)}`, { cache: 'no-store', signal })
  if (res.status !== 404) return json<Anatomy>(res)
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (body.error) throw new Error(body.error)
  return null
}

/**
 * What pulling a fine-tune of a catalogue set as asked would take (POST /api/models/finetune/plan, fornax4j#890): the set's
 * anatomy with each part's choices from the repo. A refusal (several variants, a misfit) comes back in the document,
 * with nothing downloaded; a request the backend can't plan at all is thrown with its words.
 */
export const planFinetune = (ask: FinetuneAsk, signal?: AbortSignal): Promise<Anatomy> =>
  fetch('/api/models/finetune/plan', { method: 'POST', body: JSON.stringify({ base: ask.base, repo: ask.repo, ...(ask.variant ? { variant: ask.variant } : {}), keep: ask.keep }), cache: 'no-store', signal })
    .then(r => json<Anatomy>(r))

/**
 * The Hub's fine-tunes of a catalogue set that match the words, most downloaded first (GET /api/models/finetune/browse,
 * fornax4j#977); words '' lists the most downloaded. A refusal (no token, offline, the Hub's error) is thrown with its words.
 */
export const browseFinetunes = (base: string, words: string, signal?: AbortSignal): Promise<FinetuneFound[]> =>
  fetch(`/api/models/finetune/browse?base=${encodeURIComponent(base)}${words ? `&q=${encodeURIComponent(words)}` : ''}`, { cache: 'no-store', signal })
    .then(r => json<{ repos: FinetuneFound[] }>(r)).then(b => b.repos)

/** Saves the person's notes on a model ('' removes them); the answer is what is kept about it now. */
export const saveModelNotes = (id: string, notes: string) =>
  fetch('/api/models/notes', { method: 'POST', body: JSON.stringify({ id, notes }) }).then(r => json<ModelAbout>(r))

/**
 * Loads a model, with a context of `contextLength` tokens where it takes one, else the default. With a server, `underway`
 * says it was still loading there when the backend stopped waiting.
 */
export const loadModel = (id: string, contextLength?: number) =>
  fetch('/api/models/load', { method: 'POST', body: JSON.stringify(sized({ id }, contextLength)) }).then(r => json<{ loadSeconds: number | null; underway?: boolean }>(r))

export const unloadModel = (id: string) =>
  fetch('/api/models/unload', { method: 'POST', body: JSON.stringify({ id }) }).then(r => json<{ unloaded: boolean; underway?: boolean }>(r))

/** Pins a model on the server (loading it first), or lets its pin go: a server's alone; refused with none. */
export const pinModel = (id: string, pinned: boolean, contextLength?: number) =>
  fetch(pinned ? '/api/models/pin' : '/api/models/unpin', { method: 'POST', body: JSON.stringify(pinned ? sized({ id }, contextLength) : { id }) })
    .then(r => json<{ pinned: boolean; underway?: boolean }>(r))

/** What loading a model with each of these context sizes (at most 16) would take, in the order asked. */
export const estimateContexts = (id: string, contextLengths: readonly number[], signal?: AbortSignal) =>
  fetch('/api/models/estimate', { method: 'POST', body: JSON.stringify({ id, contextLengths }), cache: 'no-store', signal })
    .then(r => json<{ estimates: ContextEstimate[] }>(r)).then(r => r.estimates)

/** A load's or pin's body, with its size when one is chosen. */
const sized = (body: { id: string }, contextLength: number | undefined) => (contextLength === undefined ? body : { ...body, contextLength })

// ---- what the streams say ----

export interface LoadStatus {
  /**
   * structuring: an OCR model has read the image, and another model now fills the schema from its text. upsampling: the
   * image model's prompt upsampler is writing the prompt it draws from (fornax-studio#226). queued: a clip on a server
   * waits its turn there, behind other clients' clips (fornax4j#1206).
   */
  state: 'loading' | 'loaded' | 'generating' | 'encoding' | 'structuring' | 'upsampling' | 'queued'
  /** With queued: its place in the server's line, from 1 (next), or null where the server doesn't say. */
  queuePosition?: number | null
  model?: string
  sizeBytes?: number
  loadSeconds?: number
  /** With structuring: what the OCR model read, and how long it took. */
  read?: string
  readSeconds?: number
}

export interface ChatDone {
  seconds: number
  firstTokenSeconds: number
  promptTokens: number
  generatedTokens: number
  tokensPerSecond: number
  text?: string
}

export interface ToolCall {
  id?: string
  type?: string
  function: { name: string; arguments: string | Record<string, unknown> }
}

export interface AssistantMessage {
  role: 'assistant'
  content: string | null
  reasoning_content?: string
  tool_calls?: ToolCall[]
}

export interface ToolResult {
  id?: string
  name: string
  arguments: Record<string, unknown>
  result: string
}

export interface ImageDone {
  url: string
  file: string
  width: number
  height: number
  /** Null where a server chose them (no preset or request set them). */
  steps: number | null
  cfg: number | null
  seed: number
  seconds: number
  secondsPerStep: number | null
  stub: boolean
  /** Where it ran: "this computer", or the server's address (fornax-studio#143); absent from an older backend. */
  ranOn?: string
  /** The prompt the upsampler wrote and the image was drawn from (fornax-studio#226); null or absent when not upsampled. */
  revisedPrompt?: string | null
}

/**
 * An image preset's prompt upsampler, as its `upsampler` default gives it (fornax-studio#226): whether it is on this
 * computer's disk, its size there, the pull that gets it and the command that does, and its title and licence. With a
 * server, `onDisk`, `sizeBytes` and `pull` are null: Studio can't see the server's disk, or download to it with a group.
 */
export interface Upsampler {
  onDisk: boolean | null
  sizeBytes: number | null
  pull: { id: string; with: readonly string[] } | null
  command: string
  title: string | null
  license: string | null
}

/** A preset's upsampler from its defaults; null for one without, or from a backend that doesn't say. */
export function upsamplerOf(defaults: Model['defaults'] | undefined): Upsampler | null {
  const u = (defaults as Record<string, unknown> | undefined)?.upsampler as Record<string, unknown> | null | undefined
  if (!u || typeof u !== 'object' || typeof u.command !== 'string') return null
  const pull = u.pull as { id?: unknown; with?: unknown } | null | undefined
  const groups = Array.isArray(pull?.with) && pull.with.every(g => typeof g === 'string') ? pull.with as string[] : null
  return {
    onDisk: typeof u.onDisk === 'boolean' ? u.onDisk : null,
    sizeBytes: typeof u.sizeBytes === 'number' ? u.sizeBytes : null,
    pull: pull && typeof pull.id === 'string' && groups ? { id: pull.id, with: groups } : null,
    command: u.command,
    title: typeof u.title === 'string' ? u.title : null,
    license: typeof u.license === 'string' ? u.license : null,
  }
}

export interface SongDone {
  url: string
  file: string
  seconds: number
  audioSeconds: number
  realtime: number
  /** Null for a run on a server, which doesn't say how it resolved the request. */
  request: Record<string, unknown> | null
  /** The seed a server made it with, as its null request can't say it (fornax-studio#143); absent from a run here. */
  seed?: number
  /** The ABC score YuE2 composed before it sang (null for ACE-Step). */
  score: string | null
  license: string | null
  stub: boolean
  /** Where it ran: "this computer", or the server's address (fornax-studio#143); absent from an older backend. */
  ranOn?: string
}

/** A sampling step of a video: of the draft (stage 1) or the refine (stage 2) in the two-stage recipe. */
export interface VideoProgress {
  step: number
  steps: number
  /** Null from a server before it has timed a step (fornax4j#1206). */
  secondsPerStep: number | null
  stage: number
  stages: number
  /** On a server (fornax4j#1206): about how long the clip takes from here, in seconds, or null where it has no estimate. */
  remainingSeconds?: number | null
}

export interface VideoDone {
  url: string
  file: string
  width: number
  height: number
  frames: number
  fps: number
  videoSeconds: number
  audio: boolean
  /** Null from a server that used its own (fornax4j#1206). */
  steps: number | null
  cfg: number | null
  seed: number
  twoStage: boolean
  seconds: number
  stub: boolean
  /** Where it ran: "this computer", or the server's address (fornax4j#1206); absent from an older backend. */
  ranOn?: string
}

export interface InspectDone extends ChatDone {
  text: string
  /** The reply parsed, when a schema was asked for and the reply is whole. */
  json: unknown
  finishReason: string | null
  /** The size of the image the model saw (scaled to 1280 on its longest side). */
  width: number
  height: number
  /** What an OCR model read, when another model filled the schema from it; and how long the reading took. */
  read: string | null
  readSeconds: number | null
  filledBy: string | null
  stub: boolean
}

/** A word Whisper heard, and when: its start and end in the audio, in seconds. */
export interface TranscriptWord {
  start: number
  end: number
  text: string
  /** How sure Whisper was of it, 0 to 1; null from a server, which doesn't say. */
  probability: number | null
}

export interface TranscribeDone {
  text: string
  /** The language heard, or given; null from a model that doesn't say (Qwen3-ASR). */
  language: string | null
  /** Each word's times, when they were asked for and the model gives them (Whisper, or a server's that does); else null. */
  words: TranscriptWord[] | null
  /** Transcribing, not loading. */
  seconds: number
  audioSeconds: number
  /** Audio seconds heard a second; null when nothing was transcribed (audio too short to hear anything in). */
  realtime: number | null
  /** The text may be cut short (a piece of Qwen3-ASR's); absent from an older backend. */
  cutShort?: boolean
  stub: boolean
  /** Where it ran: "this computer", or the server's address (fornax-studio#143); absent from an older backend. */
  ranOn?: string
}

// ---- getting models (the backend's /api/catalogue and /api/models/pull) ----

/** How much of a set is on disk: all of it, some (an interrupted download, which the next one resumes), or none. */
export type SetState = 'PRESENT' | 'PARTIAL' | 'MISSING'

export interface CatalogueSet {
  /** Fornax's name for the set ("flux2-klein"); the studio's id for it is among its aliases ("image:flux2-klein"). */
  id: string
  aliases: string[]
  /** An embedding set or a reranker is offered only with a server: Studio runs neither here (SERVER_ONLY). */
  kind: 'chat' | 'vision' | 'speech' | 'transcription' | 'image' | 'song' | 'video' | 'embedding' | 'rerank'
  title: string
  engine: string
  /** Where the weights' licence limits their use, in words; null when it doesn't. */
  license: string | null
  /** The repo is gated: its terms must be accepted on Hugging Face, and a token sent, before it downloads. */
  gated: boolean
  termsUrl: string | null
  state: SetState
  bytesOnDisk: number
  parts: { role: string; repo: string; file: string; state: SetState; bytesOnDisk: number; size: number }[]
  downloading: boolean
  progress: PullProgress | null
  /** With a Fornax4j server, why its last download there failed, as a pull's error says it, whoever started it; else null or absent. */
  failure?: PullFailure | null
  /** With a Fornax4j server, the server whose disk it is on or goes to (absent here). */
  server?: string | null
  /** What its model does, as a listed model's `capabilities` say it; absent from an older backend. */
  capabilities?: string[]
}

export interface PullProgress {
  id: string
  role: string
  file: string
  index: number
  count: number
  phase: 'CHECKING' | 'PRESENT' | 'WAITING' | 'DOWNLOADING' | 'DONE'
  bytesDone: number
  bytesTotal: number
  setBytesDone: number
  setBytesTotal: number
  /** 0 to 1, or -1 when the size isn't known. */
  fraction: number
  bytesPerSecond: number
  etaSeconds: number | null
}

export interface PullPlan {
  id: string
  complete: boolean
  /** -1 where not known here: with a server, which checks its own disk before it downloads anything. */
  bytesToDownload: number
  bytesTotal: number
  freeBytes: number
  license: string | null
  gated: boolean
  /** With a Fornax4j server, the server it downloads to (absent here). */
  server?: string | null
}

/**
 * Why a download or plan failed: a reason the Hub gave (DISK_SPACE, ACCESS_DENIED, NOT_FOUND, ...), TOKEN_REFUSED (a plan's token refused for a repo that isn't gated) or IO; with a server,
 * DISK_SPACE, NOT_FOUND, REFUSED (nothing there runs it), SERVER_ACCESS (its Hugging Face access can't get it), INVALID or SERVER, and a message that names the server.
 */
export interface PullFailure {
  id: string
  message: string
  reason: string
  termsUrl?: string
  server?: string | null
}

/** Where a feature runs: here, on the server, not with a server yet, or turned off by the server. */
export type FeatureUse = 'local' | 'server' | 'unsupported' | 'off'

/** Where models run (the backend's GET /api/placement), and where each feature does. Never the server's key. */
export interface Placement {
  placement: 'local' | 'server'
  server: string | null
  provided: boolean
  valid: boolean
  problem: string | null
  local: 'on' | 'off'
  features: Partial<Record<string, FeatureUse>>
  /**
   * With a server whose health says it (liberation-data/fornax4j#542), how long an unpinned model stays loaded unused
   * there, in minutes; null when that server never unloads one for being idle. Absent where it isn't known: no server, an
   * older server or backend.
   */
  idleMinutes?: number | null
  /** True when the server is one inside this backend (FORNAX_STUDIO_ENGINE=server, fornax4j#728); absent otherwise. */
  inProcess?: boolean
  /**
   * With a server inside this backend, the port it wanted (54154) when another program had it, so it took a free one,
   * which `server` names (fornax4j#810); absent otherwise.
   */
  portTaken?: number
  /** True on the Fornax4j Server this user's apps share on this computer (FORNAX_STUDIO_ENGINE=shared); absent otherwise. */
  shared?: boolean
  /** On the shared server, why it couldn't be joined, until it is (in fornax-api's words); absent or null otherwise. */
  notJoined?: string | null
  /**
   * True while Studio's Stop server holds the backend off the shared server (POST /api/server/stop), until Start server
   * (POST /api/server/start); absent otherwise. The one source of whether the shared server is stopped.
   */
  stopped?: boolean
}

export const loadPlacement = (): Promise<Placement> =>
  fetch('/api/placement', { cache: 'no-store' }).then(r => json<Placement>(r))

/** The catalogue's sets, and the Hugging Face references being downloaded (`following`; absent from an older backend). */
export interface Catalogue {
  models: CatalogueSet[]
  following?: string[]
}

export const loadCatalogue = (): Promise<Catalogue> =>
  fetch('/api/catalogue', { cache: 'no-store' }).then(r => json<Catalogue>(r))

/** What the Hub says of a model named by reference, before anything is downloaded (the backend's /api/models/lookup). */
export interface ModelLookup {
  /** The reference, as written. */
  id: string
  repo: string
  revision: string | null
  /** The commit the revision is now. */
  commit: string
  /** The files the reference picks; a size of -1 is one the Hub didn't give. */
  files: { path: string; size: number }[]
  /** Their total, or -1 when a size isn't known. */
  bytesTotal: number
  /** The model's card on the Hub. */
  cardUrl: string
  /** The licence as the card states it, or null: not stated. */
  license: string | null
  licenseLink: string | null
  gated: boolean
  /** The model's architecture as the card says (llama, qwen3, ...), or null. */
  architecture: string | null
  /**
   * What the model is, as the start of its GGUF says (`chat`, `embedding`, `rerank`, …): what the listing will call it once
   * downloaded. Null when the backend couldn't read it, and absent from an older one.
   */
  kind?: string | null
  /** The GGUF's pooling type (`none`, `mean`, `cls`, `last`, `rank`), or null; absent from an older backend. */
  poolingType?: string | null
}

/**
 * What the Hub says of the reference; a refusal fails with its failure: ACCESS_DENIED (gated, with termsUrl), TOKEN_REFUSED
 * (a token Hugging Face refused for a repo that isn't gated: no termsUrl), NOT_FOUND,
 * NOT_GGUF, ARCHITECTURE, ENCODER (a text encoder another model uses, fornax-studio#152), or INVALID for a reference the
 * backend won't take or a tag that matches several models.
 */
export async function lookupModel(name: string): Promise<ModelLookup> {
  const res = await fetch('/api/models/lookup', { method: 'POST', body: JSON.stringify({ name }), cache: 'no-store' })
  const body = (await res.json().catch(() => ({}))) as ModelLookup & Partial<PullFailure> & { error?: string; code?: string }
  if (!res.ok) {
    const message = failureWords(body, res)
    throw Object.assign(new Error(message), { failure: { id: name, message, reason: body.reason ?? (res.status === 400 ? 'INVALID' : 'IO'), termsUrl: body.termsUrl } })
  }
  return body
}

/**
 * What getting the set would download, with any of its optional groups (`fornax pull <set> --with <group>`), and the free
 * disk; a gated set the Hub refuses fails with its termsUrl.
 */
export async function planPull(id: string, groups: readonly string[] = []): Promise<PullPlan> {
  const res = await fetch('/api/models/plan', { method: 'POST', body: JSON.stringify(groups.length ? { id, with: groups } : { id }), cache: 'no-store' })
  const body = (await res.json().catch(() => ({}))) as PullPlan & Partial<PullFailure> & { error?: string }
  if (!res.ok) {
    const message = failureWords(body, res)
    throw Object.assign(new Error(message), { failure: { ...body, message } })
  }
  return body
}

/** A refusal's words to show: the backend's message, else its error, else the status; never one that isn't a string. */
const failureWords = (body: { message?: unknown; error?: unknown }, res: Response): string =>
  typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : `${res.status} ${res.statusText}`.trim()

export const cancelPull = (id: string) =>
  fetch('/api/models/pull/cancel', { method: 'POST', body: JSON.stringify({ id }) }).then(r => json<{ cancelled: boolean }>(r))

/** Whether the desktop app has given the backend a Hugging Face token (the page never sees the token itself). */
export const hubStatus = (): Promise<{ tokenSet: boolean }> =>
  fetch('/api/hub', { cache: 'no-store' }).then(r => json<{ tokenSet: boolean }>(r))

/**
 * Studio's model budget (fornax4j#638): the one in force (`budgetBytes`) and who chose it, what Settings saved for the
 * next start (`savedGb`, null for Automatic), and the machine's (`automatic`), which a start with none saved takes, with
 * how it was arrived at. Absent from a backend older than it, whose read then fails.
 */
export interface MemorySettings {
  budgetBytes: number
  source: 'property' | 'environment' | 'settings' | 'machine' | 'default'
  savedGb: number | null
  automatic: { bytes: number; source: 'set' | 'machine' | 'default'; reason: string }
}

export const memorySettings = (): Promise<MemorySettings> =>
  fetch('/api/settings/memory', { cache: 'no-store' }).then(r => json<MemorySettings>(r))

/** Saves the budget for the next start, in GB; null goes back to Automatic, the machine's. */
export const saveBudget = (budgetGb: number | null): Promise<MemorySettings> =>
  fetch('/api/settings/memory/budget', { method: 'POST', body: JSON.stringify({ budgetGb }) }).then(r => json<MemorySettings>(r))

/** A file in this computer's Hugging Face cache (the backend's GET /api/models/files, fornax4j#749). */
export interface CachedFile {
  repo: string
  /** Its path in the repo. */
  file: string
  size: number
  /** ready: whole; unreadable: a .gguf whose GGUF header can't be read, so nothing loads it (`reason` says why). */
  state: 'ready' | 'unreadable'
  reason: string | null
}

/** An interrupted download in the cache, or one under way (`downloading`). */
export interface PartialFile {
  repo: string
  file: string
  etag: string
  bytesSoFar: number
  size: number
  downloading: boolean
  /** The id a pull resumes it with: the catalogue set that uses the file, else the reference `repo:file`. */
  resume: string
}

export interface ModelFilesListing {
  /** With a server, its models are on its disk, and nothing of this computer's cache is listed. */
  onServer: boolean
  files: CachedFile[]
  partials: PartialFile[]
}

/** The model files on this computer, or null from a backend older than the files view (a 404). */
export const loadModelFiles = async (signal?: AbortSignal): Promise<ModelFilesListing | null> => {
  const res = await fetch('/api/models/files', { cache: 'no-store', signal })
  return res.status === 404 ? null : json<ModelFilesListing>(res)
}

/** What a delete freed: its bytes, and how many files went. */
export interface Removal {
  bytesFreed: number
  removed: number
}

/** Deletes a cached file, or ({etag}) an interrupted download; refused while a download or a loaded model holds it. */
export const deleteModelFile = (what: { repo: string; file: string } | { repo: string; etag: string }) =>
  fetch('/api/models/files/delete', { method: 'POST', body: JSON.stringify(what) }).then(r => json<Removal>(r))
