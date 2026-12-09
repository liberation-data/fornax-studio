/**
 * The Transcribe window's logic: what it sends the backend's /api/transcribe, what a model allows (Whisper times each
 * word and takes a language; Qwen3-ASR gives text alone), how a stream's events move a run along, and the WAV the page
 * makes of any audio the browser can decode.
 */

import type { LanguageChoice, LoadStatus, Model, Status, TranscribeDone, TranscriptWord } from './api'
import { bytes, seconds, serverFinishes } from './format'

/**
 * Whether the model times each word and takes the language spoken: Whisper does; Qwen3-ASR (its `words` default false)
 * detects the language itself and times nothing, and the backend refuses either asked of it.
 */
export const timesWords = (model: Pick<Model, 'defaults'> | null | undefined) => model?.defaults.words !== false

/**
 * Whether the window offers word times for the model, among the models listed with it. A listing that names
 * `word_times` for any model knows the trait, and answers for each; one that names it for none (a server from before
 * it, fornax4j#584) doesn't, so the model's own default does ({@link timesWords}).
 */
export const offersWordTimes = (model: Pick<Model, 'defaults' | 'capabilities'> | null | undefined,
  listed: readonly Pick<Model, 'capabilities'>[]) =>
  listed.some(m => m.capabilities?.includes('word_times'))
    ? model?.capabilities?.includes('word_times') === true
    : timesWords(model)

/**
 * The languages a model gives text alone in but may be told (LFM3-Audio's, its `languages` default), in order of name;
 * null for one with none to choose from (Whisper takes any code; Qwen3-ASR detects its own).
 */
export function languageChoices(model: Pick<Model, 'defaults'> | null | undefined): readonly LanguageChoice[] | null {
  const listed = model?.defaults.languages
  return Array.isArray(listed) && listed.length > 0 ? listed : null
}

/**
 * Whether the model takes the language spoken: one that times words does, but for Whisper's English-only models
 * (base.en); and one with {@link languageChoices}, but on this computer only: a Fornax4j server refuses a language for
 * a model that gives text alone (fornax4j#608), and so does Studio before sending one there.
 */
export const takesLanguage = (model: Pick<Model, 'id' | 'defaults'> | null | undefined, onServer = false) =>
  timesWords(model) ? !model?.id.endsWith('.en') : languageChoices(model) != null && !onServer

/** The fast option: Qwen3-ASR 0.6B, about twice Whisper large-v3-turbo's speed. */
export const isFast = (model: Pick<Model, 'defaults'> | null | undefined) => model?.defaults.fast === true

/** Said in the model picker after a transcription model's size: that it is the fast one, and text alone. */
export function transcriptionTraits(model: Pick<Model, 'kind' | 'defaults'>): string | null {
  if (model.kind !== 'transcription') return null
  const traits = [...(isFast(model) ? ['fast'] : []), ...(timesWords(model) ? [] : ['text only'])]
  return traits.length ? traits.join(', ') : null
}

/** Said under the picker of the chosen model, when it is one of Qwen3-ASR's: that it gives the text alone. */
export function modelHint(model: Pick<Model, 'name' | 'defaults'> | null): string | null {
  if (!model || timesWords(model)) return null
  return isFast(model) ? `${model.name} is the fast option, about twice Whisper’s speed, and gives the text only.` : `${model.name} gives the text only.`
}

export interface TranscribeForm {
  /** The WAV, as a data: URL. */
  audio: string
  /** The language spoken, as "de"; empty or "auto" to detect it. */
  language: string
  words: boolean
}

/**
 * Said under a model's language list: what Automatic does, or, on a server, that the choice is this computer's for now.
 */
export function languageWords(model: Pick<Model, 'name'> | null | undefined, onServer: boolean): string {
  const name = model?.name ?? 'This model'
  return onServer
    ? `${name} takes a language on this computer, not yet on a Fornax4j server: there it detects the language itself.`
    : `The language spoken, or Automatic for ${name} to detect it.`
}

/**
 * The request the form makes, as the backend's /api/transcribe takes it. A model that gives text alone is sent no word
 * times, which it would refuse, and a language only when it is one of its {@link languageChoices} and not on a server
 * ({@link takesLanguage}); nor is Whisper's English-only base.en sent a language, which it would ignore.
 */
export function transcribeRequest(model: Pick<Model, 'id' | 'defaults'>, form: TranscribeForm, onServer = false) {
  if (!timesWords(model)) {
    const language = form.language.trim().toLowerCase()
    const known = takesLanguage(model, onServer) && languageChoices(model)?.some(c => c.code === language)
    return { model: model.id, audio: form.audio, ...(known ? { language } : {}) }
  }
  // In lower case: whisper.cpp doesn't know "EN".
  const language = takesLanguage(model) ? form.language.trim().toLowerCase() : ''
  return { model: model.id, audio: form.audio, words: form.words, ...(language && language !== 'auto' ? { language } : {}) }
}

/** A language as the field takes it: a code of two or three letters ("de", "yue"), or empty, or "auto", to detect it. */
export const languageOk = (language: string) => /^(|auto|[a-z]{2,3})$/i.test(language.trim())

// ---- a run, as its stream moves it along ----

export interface Run {
  state: LoadStatus['state'] | 'starting'
  model: string
  sizeBytes: number | null
  loadSeconds: number | null
  /** How much of the audio is heard, 0 to 100; null until the engine says. */
  percent: number | null
  done: TranscribeDone | null
  problem: string | null
}

/**
 * Said under a transcript asked for word times that came back without them: a model on a server that times nothing
 * gives the text alone, and Studio can't always tell that before it asks. Null when they came, or weren't asked for.
 */
export const noWordTimes = (done: Pick<TranscribeDone, 'text' | 'words' | 'ranOn'>, asked: boolean): string | null =>
  asked && done.text.trim() !== '' && !done.words?.length
    ? `${done.ranOn && done.ranOn !== 'this computer' ? done.ranOn : 'The model'} gave no word times for this one: the text alone.`
    : null

/** Whether any word says how sure the model was of it: Whisper's do; a server's don't, and then the Sure column is left out. */
export const saysSure = (words: Pick<TranscriptWord, 'probability'>[]) => words.some(w => w.probability != null)

export const startRun = (model: string): Run =>
  ({ state: 'starting', model, sizeBytes: null, loadSeconds: null, percent: null, done: null, problem: null })

/** The run after one of the stream's events: status (loading, loaded, generating), progress, done or error. */
export function stepRun(run: Run, e: { event: string; data: unknown }): Run {
  const data = (e.data ?? {}) as Record<string, unknown>
  if (e.event === 'status') {
    const s = data as unknown as LoadStatus
    return {
      ...run,
      state: s.state,
      sizeBytes: s.sizeBytes ?? run.sizeBytes,
      loadSeconds: s.state === 'loaded' ? s.loadSeconds ?? null : run.loadSeconds,
    }
  }
  if (e.event === 'progress' && typeof data.percent === 'number') {
    // Qwen3-ASR's comes with each token, the same percent over and over: the same run, so nothing is drawn again.
    const percent = Math.max(0, Math.min(100, data.percent))
    return percent === run.percent ? run : { ...run, percent }
  }
  if (e.event === 'done') return { ...run, done: data as unknown as TranscribeDone, percent: 100 }
  if (e.event === 'error') return { ...run, problem: String(data.message ?? 'failed') }
  return run
}

/** The run once its stream has ended: one that ended with neither a transcript nor an error says so. */
export const endRun = (run: Run): Run =>
  run.done || run.problem ? run : { ...run, problem: 'The backend stopped before the transcript was done.' }

/** Where a run is, in words. */
export function runPhase(run: Run, modelName: string): string {
  if (run.state === 'loading') return `Loading ${modelName}${run.sizeBytes ? ` (${bytes(run.sizeBytes)})` : ''}…`
  if (run.state === 'generating') return run.percent != null ? `Transcribing: ${run.percent}%` : 'Transcribing…'
  return 'Starting…'
}

/** Said when the page stops a run: its request closing is what stops the backend. */
export const STOPPED = 'Stopped. The backend stops at its next token or percent; audio it is already encoding is encoded first.'

/** Said by a transcript that may not be whole. */
export const cutShortNote = (done: Pick<TranscribeDone, 'cutShort'>) =>
  done.cutShort === true ? 'This transcript may be cut short: the model ran out of tokens before it had written all it heard.' : null

/** Said instead of offering to transcribe when the backend, from an older Fornax, can't: it lists no such model at all. */
export const cannotTranscribe = (status: Pick<Status, 'models'> | null) =>
  status && !status.models.some(m => m.kind === 'transcription')
    ? 'This build’s Fornax can’t transcribe: its backend is older than this window.' : null

/** What a request refused before it began says: the backend's own words, or, for one too big for it, what to do. */
export function refusalWords(e: unknown): string {
  if ((e as { status?: number } | null)?.status === 413)
    return `The recording is too big for the backend. ${LIMIT_WORDS}`
  return e instanceof Error ? e.message : String(e)
}

/** What a run whose request failed or was stopped says: nothing more once it has its transcript, or the backend's own error. */
export const failureWords = (run: Run, e: unknown, stopped: boolean, on: string | null = null) =>
  run.done || run.problem ? null
    // a server goes on to the end when the page hangs up (fornax-studio#143)
    : stopped ? on ? serverFinishes(on, 'transcript') : STOPPED
    : refusalWords(e)

/** A time in the audio, as m:ss.s: "0:03.2", "12:40.0". */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const tenths = Math.round(seconds * 10)
  const m = Math.floor(tenths / 600), s = (tenths % 600) / 10
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}

// ---- audio to WAV ----

/** The rate the page resamples to: Whisper's and Qwen3-ASR's, so nothing finer is worth sending. */
export const TRANSCRIBE_RATE = 16000

/** The largest request the backend takes; past it, a 413 (its MAX_TRANSCRIBE_BYTES). */
export const MAX_REQUEST_BYTES = 128 * 1024 * 1024

/** The largest WAV whose request fits: base64 is 4 bytes for 3, and the rest of the request is well under 1 KB. */
export const MAX_WAV_BYTES = Math.floor((MAX_REQUEST_BYTES - 1024) / 4) * 3

/** The most audio the page's WAV can hold: about 52 minutes. */
export const MAX_SAMPLES = (MAX_WAV_BYTES - 44) / 2
const MAX_SECONDS = MAX_SAMPLES / TRANSCRIBE_RATE
const LIMIT_WORDS = `It takes up to ${Math.floor(MAX_SECONDS / 60)} minutes at a time: split the recording, and transcribe each part.`

/** Why audio this long isn't sent, or null when it fits. */
export const tooLong = (name: string, length: number) =>
  length > MAX_SECONDS ? `${name} is ${seconds(length)} long, too much for the backend. ${LIMIT_WORDS}` : null

/** Why a WAV sent as it is, undecoded, isn't; or null when it fits. */
export const wavTooBig = (name: string, size: number) =>
  size > MAX_WAV_BYTES ? `${name} is too big to send as it is (${bytes(size)}; at most ${bytes(MAX_WAV_BYTES)}), and this page can’t decode it to make it smaller. Split it, or convert it to 16 kHz mono.` : null

/** Where an MP3's or raw AAC's audio begins: after its ID3 tag, whose size is in its first 10 bytes; 0 with none. */
export const audioStart = (b: Uint8Array) =>
  b.length >= 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + (b[6]! << 21 | b[7]! << 14 | b[8]! << 7 | b[9]!) : 0

/**
 * Whether the browser only estimates the length of the audio that begins so, from its first frames' bitrate: an MP3 whose
 * first frame doesn't count the rest (Xing, Info, VBRI), or raw AAC. At a variable bitrate it can be many times too long.
 */
export const lengthEstimated = (b: Uint8Array) =>
  b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && !/Xing|Info|VBRI/.test(String.fromCharCode(...b.subarray(0, 64)))

/** The fewest seconds an MP3 or raw AAC of so many bytes lasts: at AAC's most, 576 kbit/s (stereo at 48 kHz). */
export const leastSeconds = (size: number) => size / 72_000

/** Whether bytes begin as a WAV does: RIFF, then WAVE. */
export function isWavBytes(b: Uint8Array): boolean {
  const tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
  return b.length >= 12 && tag(0) === 'RIFF' && tag(8) === 'WAVE'
}

/** The channels averaged into one. */
export function mixDown(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0]
  if (!first) return new Float32Array(0)
  if (channels.length === 1) return first
  const out = new Float32Array(first.length)
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i]! += (ch[i] ?? 0) / channels.length
  return out
}

/** Mono samples (-1 to 1) as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(out.buffer)
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true) // the fmt chunk's size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true) // bytes a second
  v.setUint16(32, 2, true) // bytes a frame
  v.setUint16(34, 16, true) // bits a sample
  ascii(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0))
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true)
  }
  return out
}

/** Bytes as a data: URL of their type. */
export function dataUrl(b: Uint8Array, type = 'audio/wav'): string {
  let binary = ''
  for (let i = 0; i < b.length; i += 0x8000) binary += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(binary)}`
}
