import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Model, TranscribeDone } from './api'
import { defaultModel } from './state'
import { pickerDetail } from './parts'
import { toClip } from './Transcribe'
import {
  offersWordTimes,
  noWordTimes, saysSure,
  MAX_REQUEST_BYTES, MAX_SAMPLES, MAX_WAV_BYTES, STOPPED, cannotTranscribe, clock, cutShortNote, dataUrl, encodeWav, endRun, failureWords, isFast,
  isWavBytes, languageChoices, languageOk, languageWords, mixDown, modelHint, refusalWords, runPhase, startRun, stepRun, takesLanguage, timesWords, tooLong,
  transcribeRequest, transcriptionTraits, wavTooBig,
} from './transcription'

const model = (id: string, defaults: Model['defaults'], more: Partial<Model> = {}): Model => ({
  id, kind: 'transcription', name: id, engine: 'whisper.cpp', available: true, sizeBytes: 1, parts: [], defaults, loaded: false,
  inUse: false, loading: false, lastUsed: null, loadSeconds: null, stub: false, license: null, ...more,
})

// As the backend lists them: the catalogue's order, Whisper large-v3-turbo first.
const turbo = model('transcription:whisper-large-v3-turbo', { words: true, fast: false }, { name: 'Whisper large-v3-turbo', sizeBytes: 1_600_000_000 })
const base = model('transcription:whisper-base.en', { words: true, fast: false }, { name: 'Whisper base.en', sizeBytes: 150_000_000 })
const asrFast = model('transcription:qwen3-asr-0.6b', { words: false, fast: true }, { name: 'Qwen3-ASR 0.6B', engine: 'llama.cpp', sizeBytes: 1_000_000_000 })
const asr = model('transcription:qwen3-asr-1.7b', { words: false, fast: false }, { name: 'Qwen3-ASR 1.7B', engine: 'llama.cpp', sizeBytes: 2_000_000_000 })
const languages = [{ code: 'ar', name: 'Arabic' }, { code: 'de', name: 'German' }, { code: 'ja', name: 'Japanese' }]
const lfm3 = model('transcription:lfm3-audio', { words: false, fast: false, languages },
  { name: 'LFM3-Audio 2B (speech to text)', engine: 'llama.cpp', sizeBytes: 3_000_000_000 })
const all = [turbo, base, asrFast, asr]
const form = { audio: 'data:audio/wav;base64,UklGRg==', language: ' de ', words: true }

describe('the model picker', () => {
  it('starts with Whisper large-v3-turbo, not the smallest', () => {
    expect(defaultModel(all, 'transcription')?.id).toBe('transcription:whisper-large-v3-turbo')
    expect(defaultModel([base, asrFast], 'transcription')?.id).toBe('transcription:whisper-base.en')
    expect(defaultModel(all, 'transcription', 'transcription:qwen3-asr-0.6b')?.id).toBe('transcription:qwen3-asr-0.6b')
  })

  it('marks the fast one, and Qwen3-ASR as text only', () => {
    expect(isFast(asrFast)).toBe(true)
    expect(isFast(turbo)).toBe(false)
    expect(transcriptionTraits(asrFast)).toBe('fast, text only')
    expect(transcriptionTraits(asr)).toBe('text only')
    expect(transcriptionTraits(turbo)).toBeNull()
    expect(transcriptionTraits({ kind: 'vision', defaults: { fast: true } })).toBeNull()
    expect(pickerDetail(asrFast)).toBe('954\u00a0MB · loads when used · fast, text only')
    expect(pickerDetail(turbo)).toBe('1.49\u00a0GB · loads when used')
  })

  it('takes word times and a language from Whisper only', () => {
    expect(timesWords(turbo)).toBe(true)
    expect(timesWords(asrFast)).toBe(false)
    // A model that doesn't say is taken to, as the backend takes it.
    expect(timesWords(model('x', {}))).toBe(true)
    expect(modelHint(turbo)).toBeNull()
    expect(modelHint(asrFast)).toBe('Qwen3-ASR 0.6B is the fast option, about twice Whisper’s speed, and gives the text only.')
    expect(modelHint(asr)).toBe('Qwen3-ASR 1.7B gives the text only.')
  })
})

describe('LFM3-Audio’s languages (fornax4j#660)', () => {
  it('are its own list, on this computer only', () => {
    expect(languageChoices(lfm3)).toEqual(languages)
    expect([turbo, base, asrFast].map(languageChoices)).toEqual([null, null, null])
    expect(languageChoices(model('x', { words: false, languages: [] }))).toBeNull()
    expect(takesLanguage(lfm3)).toBe(true)
    expect(takesLanguage(lfm3, true)).toBe(false)   // a server refuses one for a text-only model (fornax4j#608)
    expect(takesLanguage(turbo, true)).toBe(true)   // Whisper's is the server's to take
    expect(takesLanguage(asrFast)).toBe(false)
  })

  it('sends one from its list, and nothing else', () => {
    expect(transcribeRequest(lfm3, form)).toEqual({ model: lfm3.id, audio: form.audio, language: 'de' })   // no word times
    expect(transcribeRequest(lfm3, { ...form, language: 'auto' })).toEqual({ model: lfm3.id, audio: form.audio })
    expect(transcribeRequest(lfm3, { ...form, language: 'yue' })).toEqual({ model: lfm3.id, audio: form.audio })   // a Whisper code
    expect(transcribeRequest(lfm3, form, true)).toEqual({ model: lfm3.id, audio: form.audio })
    expect(transcribeRequest(asrFast, form)).toEqual({ model: asrFast.id, audio: form.audio })
  })

  it('say what Automatic does, or that a server detects it', () => {
    expect(languageWords(lfm3, false)).toBe('The language spoken, or Automatic for LFM3-Audio 2B (speech to text) to detect it.')
    expect(languageWords(lfm3, true)).toBe('LFM3-Audio 2B (speech to text) takes a language on this computer, not yet on a Fornax4j server: there it detects the language itself.')
  })
})

describe('transcribeRequest', () => {
  it('sends Whisper the language and word times', () => {
    expect(transcribeRequest(turbo, form)).toEqual({ model: turbo.id, audio: form.audio, words: true, language: 'de' })
  })

  it('leaves the language out to detect it', () => {
    expect(transcribeRequest(turbo, { ...form, language: '', words: false })).toEqual({ model: turbo.id, audio: form.audio, words: false })
    expect(transcribeRequest(turbo, { ...form, language: 'Auto' })).not.toHaveProperty('language')
  })

  it('sends Qwen3-ASR neither, which it would refuse', () => {
    expect(transcribeRequest(asrFast, form)).toEqual({ model: asrFast.id, audio: form.audio })
  })

  it('sends the language in lower case, as whisper.cpp knows it', () => {
    expect(transcribeRequest(turbo, { ...form, language: 'EN' })).toMatchObject({ language: 'en' })
  })

  it('sends English-only Whisper no language, which it would ignore, but word times', () => {
    expect([turbo, base, asr].map(m => takesLanguage(m))).toEqual([true, false, false])
    expect(transcribeRequest(base, form)).toEqual({ model: base.id, audio: form.audio, words: true })
  })

  it('takes a language code, or nothing', () => {
    expect(['', 'auto', 'de', 'EN', 'yue', ' ja '].every(languageOk)).toBe(true)
    expect(['german', 'd', 'de-DE', '1'].some(languageOk)).toBe(false)
  })
})

describe('a run', () => {
  const events = (...es: [string, unknown][]) => es.reduce((run, [event, data]) => stepRun(run, { event, data }), startRun(turbo.id))

  it('loads, transcribes with progress, and is done', () => {
    const loading = events(['status', { state: 'loading', model: turbo.id, sizeBytes: 1_600_000_000 }])
    expect(runPhase(loading, 'Whisper large-v3-turbo')).toBe('Loading Whisper large-v3-turbo (1.49\u00a0GB)…')
    const going = events(['status', { state: 'loading', sizeBytes: 5 }], ['status', { state: 'loaded', loadSeconds: 2.5 }],
      ['status', { state: 'generating' }], ['progress', { percent: 40 }])
    expect(going).toMatchObject({ state: 'generating', loadSeconds: 2.5, percent: 40, done: null })
    expect(runPhase(going, 'x')).toBe('Transcribing: 40%')
    const done = { text: 'Hallo.', language: 'de', words: null, seconds: 1, audioSeconds: 3, realtime: 3, stub: true }
    expect(stepRun(going, { event: 'done', data: done })).toMatchObject({ done, percent: 100 })
  })

  it('says it is transcribing before any progress, and keeps a loaded model\'s load time unknown', () => {
    const run = events(['status', { state: 'generating' }])
    expect(runPhase(run, 'x')).toBe('Transcribing…')
    expect(run.loadSeconds).toBeNull()
    expect(runPhase(startRun('x'), 'x')).toBe('Starting…')
  })

  it('takes an error, and ignores what it does not know', () => {
    expect(events(['error', { message: 'out of memory' }]).problem).toBe('out of memory')
    expect(events(['error', {}]).problem).toBe('failed')
    expect(events(['ping', 'x'], ['progress', { percent: 'no' }])).toEqual(startRun(turbo.id))
    expect(events(['progress', { percent: 140 }]).percent).toBe(100)
  })

  it('is the same run when a percent is said again, as Qwen3-ASR says it with each token', () => {
    const going = events(['status', { state: 'generating' }], ['progress', { percent: 33 }])
    expect(stepRun(going, { event: 'progress', data: { percent: 33 } })).toBe(going)
    expect(stepRun(going, { event: 'progress', data: { percent: 66 } }).percent).toBe(66)
  })

  it('says when the stream ends with neither a transcript nor an error', () => {
    expect(endRun(events(['status', { state: 'generating' }])).problem).toMatch(/stopped before/)
    const failed = events(['error', { message: 'out of memory' }])
    expect(endRun(failed)).toBe(failed)
    const done = events(['done', { text: '' }])
    expect(endRun(done)).toBe(done)
  })

  it('notes a transcript that may be cut short, and none when an older backend does not say', () => {
    const done: TranscribeDone = { text: 'x', language: null, words: null, seconds: 1, audioSeconds: 3, realtime: 3, stub: false }
    expect(cutShortNote({ ...done, cutShort: true })).toMatch(/may be cut short/)
    expect(cutShortNote({ ...done, cutShort: false })).toBeNull()
    expect(cutShortNote(done)).toBeNull()
  })

  it('says stopping stops the backend', () => {
    expect(STOPPED).toMatch(/^Stopped\. The backend stops at its next token or percent/)
  })

  it('says what to do about a request too big for the backend, and the backend\'s own refusals as they are', () => {
    const refused = (message: string, status: number) => Object.assign(new Error(message), { status })
    expect(refusalWords(refused('the request is larger than 128\u00a0MB', 413))).toMatch(/up to 52 minutes.*split/)
    expect(refusalWords(refused('Qwen3-ASR 0.6B gives text only, with no word times: choose a Whisper model for them', 400))).toMatch(/^Qwen3-ASR/)
    expect(refusalWords(new TypeError('Failed to fetch'))).toBe('Failed to fetch')
  })

  it('says Stopped, or why it failed, only when the run has not ended', () => {
    const going = events(['status', { state: 'generating' }])
    expect(failureWords(going, new Error('aborted'), true)).toBe(STOPPED)
    expect(failureWords(going, new TypeError('network error'), false)).toBe('network error')
    const done = events(['done', { text: 'x' }])
    expect(failureWords(done, new Error('aborted'), true)).toBeNull()
    expect(failureWords(done, new TypeError('network error'), false)).toBeNull()
    expect(failureWords(events(['error', { message: 'out of memory' }]), new Error('aborted'), true)).toBeNull()
  })

  it('says a server finishes the transcript anyway when the page stops waiting (fornax-studio#143)', () => {
    const going = events(['status', { state: 'generating', ranOn: 'http://127.0.0.1:54154' }])
    expect(failureWords(going, new Error('aborted'), true, 'http://127.0.0.1:54154'))
      .toBe("Stopped waiting. http://127.0.0.1:54154 finishes the transcript anyway, and it isn't shown here.")
    expect(failureWords(going, new Error('aborted'), true, null)).toBe(STOPPED)
  })

  it('says a backend too old to transcribe is', () => {
    expect(cannotTranscribe(null)).toBeNull()
    expect(cannotTranscribe({ models: all.map(m => ({ ...m, available: false })) })).toBeNull()
    expect(cannotTranscribe({ models: [model('c', {}, { kind: 'chat' })] })).toMatch(/older/)
  })

  it('tells the time in the audio', () => {
    expect(clock(3.24)).toBe('0:03.2')
    expect(clock(760)).toBe('12:40.0')
    expect(clock(59.96)).toBe('1:00.0')
    expect(clock(Number.NaN)).toBe('—')
  })
})

describe('audio to WAV', () => {
  it('writes a 16-bit mono PCM WAV', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2, 0.5]), 16000)
    const v = new DataView(wav.buffer)
    expect(wav.length).toBe(44 + 10)
    expect(isWavBytes(wav)).toBe(true)
    expect(v.getUint32(4, true)).toBe(36 + 10)
    expect([v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint32(28, true), v.getUint16(32, true), v.getUint16(34, true)])
      .toEqual([1, 1, 16000, 32000, 2, 16])
    expect(v.getUint32(40, true)).toBe(10)
    expect([0, 1, 2, 3, 4].map(i => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767, 16384])
  })

  it('mixes channels to one', () => {
    expect(Array.from(mixDown([new Float32Array([1, 0.5]), new Float32Array([0, -0.5])]))).toEqual([0.5, 0])
    const one = new Float32Array([0.25])
    expect(mixDown([one])).toBe(one)
    expect(mixDown([]).length).toBe(0)
  })

  it('knows a WAV by its bytes', () => {
    expect(isWavBytes(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBe(true)
    expect(isWavBytes(new TextEncoder().encode('ID3\u0004 mp3 bytes'))).toBe(false)
  })

  it('makes a data: URL of the bytes, as the backend reads them', () => {
    const url = dataUrl(new Uint8Array([82, 73, 70, 70]))
    expect(url).toBe('data:audio/wav;base64,UklGRg==')
    const big = new Uint8Array(100_000).fill(7)
    expect(Buffer.from(dataUrl(big).split(',')[1] ?? '', 'base64').equals(Buffer.from(big))).toBe(true)
  })
})

describe('a recording too big for a request', () => {
  it('lets through the longest whose request fits', () => {
    const request = (wavBytes: number) => JSON.stringify(transcribeRequest(turbo, { ...form, audio: 'data:audio/wav;base64,' })).length + Math.ceil(wavBytes / 3) * 4
    expect(request(MAX_WAV_BYTES)).toBeLessThanOrEqual(MAX_REQUEST_BYTES)
    expect(request(MAX_WAV_BYTES + 1024)).toBeGreaterThan(MAX_REQUEST_BYTES)
    expect(tooLong('a.mp3', MAX_SAMPLES / 16000)).toBeNull()
    expect(tooLong('a.mp3', 3600)).toBe('a.mp3 is 60 min 0 s long, too much for the backend. It takes up to 52 minutes at a time: split the recording, and transcribe each part.')
    expect(wavTooBig('a.wav', MAX_WAV_BYTES)).toBeNull()
    expect(wavTooBig('a.wav', MAX_WAV_BYTES + 1)).toMatch(/convert it to 16 kHz mono/)
  })

  const decoding = (decodeAudioData: (b: ArrayBuffer) => Promise<unknown>) => {
    const decode = vi.fn(decodeAudioData)
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = decode })
    return decode
  }
  const buffer = (length: number, read = vi.fn(() => new Float32Array(length))) =>
    ({ numberOfChannels: 1, length, sampleRate: 16000, duration: length / 16000, getChannelData: read })
  const file = new File(['RIFF\0\0\0\0WAVEfmt '], 'a.wav')
  const m4a = new File(['\0\0\0 ftypM4A '], 'a.m4a')
  afterEach(() => vi.unstubAllGlobals())

  it('is sent as it is when it is a WAV that fits as it is, as a long one at 8 kHz does', async () => {
    const wav = dataUrl(new Uint8Array(await file.arrayBuffer()))
    const decode = decoding(async () => buffer(MAX_SAMPLES + 1))
    expect(await toClip(file, async () => 4800)).toMatchObject({ wav, seconds: 4800 })
    expect(decode).not.toHaveBeenCalled()
    expect(await toClip(file, async () => null)).toMatchObject({ wav, seconds: (MAX_SAMPLES + 1) / 16000 })
  })

  it('is not told by the length of an MP3 or AAC the browser only estimates', async () => {
    const decode = decoding(async () => buffer(16000))
    const id3 = [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 2, 0, ...new Array<number>(256).fill(0)]
    const mp3 = [0xff, 0xfb, 0x90, 0xc0], aac = [0xff, 0xf1, 0x50, 0x80]
    const xing = [...mp3, ...new Array<number>(17).fill(0), 0x58, 0x69, 0x6e, 0x67]
    const of = (...bytes: number[]) => new File([new Uint8Array(bytes)], 'a.mp3')
    for (const f of [of(...mp3), of(...aac), of(...id3, ...mp3)])
      expect(await toClip(f, async () => 5369)).toMatchObject({ seconds: 1 })
    decode.mockClear()
    for (const f of [of(...xing), of(...id3, ...xing)]) await expect(toClip(f, async () => 5369)).rejects.toThrow(/too much/)
    expect(decode).not.toHaveBeenCalled()
  })

  it('is refused undecoded when its bytes alone say it is too long, however its length was estimated', async () => {
    const decode = decoding(async () => buffer(16000))
    const big = new File([new Uint8Array([0xff, 0xfb, 0x90, 0xc0])], 'a.mp3')
    Object.defineProperty(big, 'size', { value: 300_000_000 })
    await expect(toClip(big, async () => 9000)).rejects.toThrow(/too much/)
    expect(decode).not.toHaveBeenCalled()
  })

  it('is not decoded when its length is known', async () => {
    const decode = decoding(async () => buffer(10))
    await expect(toClip(m4a, async () => 4000)).rejects.toThrow(/66 min 40 s long/)
    expect(decode).not.toHaveBeenCalled()
  })

  it('is not made into a WAV when only decoding tells its length', async () => {
    const read = vi.fn(() => new Float32Array(0))
    decoding(async () => buffer(MAX_SAMPLES + 1, read))
    await expect(toClip(m4a, async () => null)).rejects.toThrow(/too much for the backend/)
    expect(read).not.toHaveBeenCalled()
  })

  it('is not sent as it is when it cannot be decoded', async () => {
    decoding(async () => { throw new Error('Unable to decode audio data') })
    const read = vi.fn()
    const big = { name: 'a.wav', size: MAX_WAV_BYTES + 1, arrayBuffer: read.mockResolvedValue(new ArrayBuffer(8)), slice: () => file } as unknown as File
    await expect(toClip(big, async () => null)).rejects.toThrow(/too big to send as it is/)
    expect(read).toHaveBeenCalledOnce()
  })

  it('leaves one that fits: decoded, or a WAV the browser can not decode as it is', async () => {
    decoding(async () => buffer(16000))
    expect(await toClip(file, async () => null)).toMatchObject({ name: 'a.wav', seconds: 1 })
    // Decoding takes the bytes it is given: what is sent is read afresh.
    decoding(async b => { structuredClone(b, { transfer: [b] }); throw new Error('no') })
    expect(await toClip(file, async () => null)).toMatchObject({ seconds: null, wav: dataUrl(new Uint8Array(await file.arrayBuffer())) })
    await expect(toClip(new File(['hello, there'], 'a.txt'), async () => null)).rejects.toThrow(/Couldn’t read a\.txt/)
  })
})

describe('noWordTimes', () => {
  const done = { text: 'Hello there.', words: null, ranOn: 'http://gpu:8080' }
  it('says a server gave the text alone when word times were asked for and none came (fornax-studio#150)', () => {
    expect(noWordTimes(done, true)).toBe('http://gpu:8080 gave no word times for this one: the text alone.')
    expect(noWordTimes({ ...done, words: [], ranOn: 'this computer' }, true)).toBe('The model gave no word times for this one: the text alone.')
  })
  it('says nothing when they came, weren\'t asked for, or nothing was heard', () => {
    expect(noWordTimes({ ...done, words: [{ start: 0, end: 0.5, text: 'Hello', probability: null }] }, true)).toBeNull()
    expect(noWordTimes(done, false)).toBeNull()
    expect(noWordTimes({ ...done, text: ' ' }, true)).toBeNull()
  })
})

describe('saysSure', () => {
  it('keeps the Sure column for Whisper\'s words and leaves it out for a server\'s, which carry none (fornax-studio#150)', () => {
    expect(saysSure([{ probability: 0.9 }, { probability: null }])).toBe(true)
    expect(saysSure([{ probability: null }, { probability: null }])).toBe(false)
  })
})

describe('offersWordTimes', () => {
  const whisper = { defaults: { words: true }, capabilities: ['transcription'] }
  const qwen = { defaults: { words: false }, capabilities: ['transcription'] }
  it('goes by the model\'s own default where the listing names word_times for no model, as a server from before it (fornax4j#584)', () => {
    expect(offersWordTimes(whisper, [whisper, qwen])).toBe(true)
    expect(offersWordTimes(qwen, [whisper, qwen])).toBe(false)
  })
  it('goes by the listing where it names word_times for any model', () => {
    const timing = { defaults: {}, capabilities: ['transcription', 'word_times'] }
    expect(offersWordTimes(timing, [timing, whisper])).toBe(true)
    expect(offersWordTimes(whisper, [timing, whisper])).toBe(false)
  })
})
