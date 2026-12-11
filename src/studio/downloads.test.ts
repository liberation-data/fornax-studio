import { describe, expect, it } from 'vitest'
import type { CatalogueSet, PullFailure, PullProgress } from './api'
import { byteRate, catalogueEmpty, latest, offered, orderSets, progressWords, refusal, refusalTerms, setAction, setFailure, setStage, setState, setStateOf, timeLeft, TOKEN_REFUSED, withoutRefusals } from './downloads'

const progress = (p: Partial<PullProgress>): PullProgress => ({
  id: 'flux2-klein', role: 'diffusion_model', file: 'flux.safetensors', index: 0, count: 3, phase: 'DOWNLOADING',
  bytesDone: 0, bytesTotal: 100, setBytesDone: 0, setBytesTotal: 100, fraction: 0, bytesPerSecond: 0, etaSeconds: null, ...p,
})

const set = (s: Partial<CatalogueSet>): CatalogueSet => ({
  id: 'x', aliases: [], kind: 'image', title: 'X', engine: 'stable-diffusion.cpp', license: null, gated: false, termsUrl: null,
  state: 'MISSING', bytesOnDisk: 0, parts: [], downloading: false, progress: null, ...s,
})

describe('timeLeft', () => {
  it('says seconds, minutes, then hours and minutes', () => {
    expect(timeLeft(0.2)).toBe('1 s')
    expect(timeLeft(45)).toBe('45 s')
    expect(timeLeft(180)).toBe('3 min')
    expect(timeLeft(3600)).toBe('1 h')
    expect(timeLeft(4800)).toBe('1 h 20 min')
  })
})

describe('progressWords', () => {
  it('says how much of how much, the rate and the time left', () => {
    const p = progress({ setBytesDone: 1.2 * 2 ** 30, setBytesTotal: 4.5 * 2 ** 30, fraction: 0.27, bytesPerSecond: 38 * 2 ** 20, etaSeconds: 90 })
    expect(progressWords(p)).toBe('1.20\u00a0GB of 4.50\u00a0GB · 38.0\u00a0MB/s · 2 min left')
    expect(byteRate(38 * 2 ** 20)).toBe('38.0\u00a0MB/s')
  })

  it('leaves out what it doesn\'t know yet', () => {
    expect(progressWords(progress({ setBytesDone: 512, setBytesTotal: -1, fraction: -1 }))).toBe('512\u00a0B')
    expect(progressWords(progress({ setBytesDone: 100, fraction: 1, bytesPerSecond: 10, etaSeconds: 0 }))).toBe('100\u00a0B of 100\u00a0B · 10\u00a0B/s')
  })

  it('says what it is doing before bytes arrive', () => {
    expect(progressWords(progress({ phase: 'CHECKING' }))).toBe('Checking flux.safetensors…')
    expect(progressWords(progress({ phase: 'WAITING' }))).toBe('Waiting for another download of flux.safetensors…')
  })
})

describe('setState', () => {
  it('says how much is on disk, or how far its download has got', () => {
    expect(setState(set({ state: 'PRESENT' }), null)).toEqual({ color: 'green', words: 'Downloaded' })
    expect(setState(set({ state: 'PARTIAL' }), null)).toEqual({ color: 'amber', words: 'Part downloaded' })
    expect(setState(set({}), null)).toEqual({ color: 'off', words: 'Not downloaded' })
    expect(setState(set({ downloading: true }), null).words).toBe('Downloading…')
    expect(setState(set({}), progress({ fraction: 0.426 })).words).toBe('Downloading 42%')
  })
})

describe('offered', () => {
  it('keeps the kinds the studio has windows for, in its order', () => {
    const sets = [set({ id: 'v', kind: 'video' }), set({ id: 's', kind: 'speech' }), set({ id: 'c', kind: 'chat' }), set({ id: 'i', kind: 'image' }),
      set({ id: 't', kind: 'transcription', aliases: ['transcription:t'] }), set({ id: 'old', kind: 'transcription' })]
    expect(offered(sets).map(s => s.id)).toEqual(['c', 't', 'i', 'v'])
  })

  it('with a server, keeps every set the backend offers, speech after Studio\'s own kinds (fornax-studio#147)', () => {
    const sets = [set({ id: 's', kind: 'speech' }), set({ id: 'c', kind: 'chat' }), set({ id: 'i', kind: 'image' }),
      set({ id: 't', kind: 'transcription', aliases: ['transcription:t'] }), set({ id: 'old', kind: 'transcription' }), set({ id: 'got', kind: 'speech', state: 'PRESENT' })]
    expect(offered(sets, new Set(), true).map(s => s.id)).toEqual(['c', 't', 'old', 'i', 's'])
    expect(offered(sets).map(s => s.id), 'here, as before').toEqual(['c', 't', 'i'])
  })

  it('with a server, lists an embedding set after speech, and offers none without one (fornax-studio#105)', () => {
    const sets = [set({ id: 'e', kind: 'embedding' }), set({ id: 's', kind: 'speech' }), set({ id: 'c', kind: 'chat' })]
    expect(offered(sets, new Set(), true).map(s => s.id)).toEqual(['c', 's', 'e'])
    expect(offered(sets).map(s => s.id)).toEqual(['c'])
  })

  it('with a server, lists a reranker after the embedding sets and before video, and offers none without one (#215)', () => {
    const sets = [set({ id: 'v', kind: 'video' }), set({ id: 'r', kind: 'rerank' }), set({ id: 'e', kind: 'embedding' }), set({ id: 'c', kind: 'chat' })]
    expect(offered(sets, new Set(), true).map(s => s.id)).toEqual(['c', 'e', 'r', 'v'])
    expect(offered(sets).map(s => s.id), 'Studio runs no reranker on this computer').toEqual(['c', 'v'])
  })

  it('leaves out what is on disk, unless it is downloading or was just got', () => {
    const sets = [set({ id: 'got', state: 'PRESENT' }), set({ id: 'part', state: 'PARTIAL' }), set({ id: 'busy', state: 'PRESENT', downloading: true }),
      set({ id: 'just', state: 'PRESENT' })]
    expect(offered(sets, new Set(['just'])).map(s => s.id)).toEqual(['part', 'busy', 'just'])
  })
})

describe('catalogueEmpty', () => {
  it('says it is reading, that it could not, or that everything is on disk', () => {
    expect(catalogueEmpty(null, null)).toBe('Reading the catalogue…')
    expect(catalogueEmpty([], null)).toBe('Every model Fornax4j knows by name is downloaded.')
    expect(catalogueEmpty([], '404 Not Found')).toBe("Couldn't read Fornax4j's catalogue: 404 Not Found")
  })
})

describe('latest', () => {
  const deferred = <T,>() => {
    let resolve!: (v: T) => void, reject!: (e: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }

  it('drops an earlier answer that comes after a later request', async () => {
    const take = latest()
    const seen: string[] = []
    const early = deferred<string>(), late = deferred<string>()
    take(early.promise, v => seen.push(v), () => seen.push('failed'))
    take(late.promise, v => seen.push(v), () => seen.push('failed'))
    late.resolve('downloading: false')
    early.resolve('downloading: true')
    await Promise.all([early.promise, late.promise])
    await Promise.resolve()
    expect(seen).toEqual(['downloading: false'])
  })

  it('drops an earlier failure too, and passes on the latest one', async () => {
    const take = latest()
    const seen: string[] = []
    const early = deferred<string>(), late = deferred<string>()
    take(early.promise, v => seen.push(v), () => seen.push('early failed'))
    take(late.promise, v => seen.push(v), e => seen.push(String(e)))
    early.reject(new Error('stale'))
    late.reject('ACCESS_DENIED')
    await Promise.allSettled([early.promise, late.promise])
    await Promise.resolve()
    expect(seen).toEqual(['ACCESS_DENIED'])
  })
})

describe('refusal', () => {
  const denied = { id: 'ltx', reason: 'ACCESS_DENIED', message: 'the Hub said no', termsUrl: 'https://huggingface.co/x' }
  it('is none before the Hub refuses, gated or not', () => {
    expect(refusal(null, null)).toBeNull()
    expect(refusal(null, undefined)).toBeNull()
  })
  it('is the size’s, with the Hub’s own message', () => expect(refusal(denied, null)).toBe(denied))
  it('is the last download’s when anyone may ask the size', () => expect(refusal(null, denied)).toBe(denied))
  it('gives way to the size’s own failure, which is later', () =>
    expect(refusal({ id: 'ltx', reason: 'IO', message: 'no network' }, denied)).toBeNull())
  it('is no other failure', () => expect(refusal({ ...denied, reason: 'IO' }, { ...denied, reason: 'DISK_SPACE' })).toBeNull())
  it('is a token the Hub refused for a repo that needs none, which a token given here answers too', () => {
    const refused = { id: 'ltx', reason: TOKEN_REFUSED, message: 'the token was refused' }
    expect(refusal(refused, null)).toBe(refused)
    expect(refusal(null, refused)).toBe(refused)
  })
})

describe('refusalTerms', () => {
  const terms = 'https://huggingface.co/acme/gated'
  it('is the refusal’s, else the gated set’s', () => {
    expect(refusalTerms({ id: 'x', reason: 'ACCESS_DENIED', message: 'no', termsUrl: 'https://huggingface.co/x' }, terms)).toBe('https://huggingface.co/x')
    expect(refusalTerms({ id: 'x', reason: 'ACCESS_DENIED', message: 'no' }, terms)).toBe(terms)
    expect(refusalTerms(null, terms)).toBe(terms)
    expect(refusalTerms(null, null)).toBeNull()
  })
  it('is none for a token refused for a repo that needs none, whatever the set says', () =>
    expect(refusalTerms({ id: 'x', reason: TOKEN_REFUSED, message: 'the token was refused' }, terms)).toBeNull())
})

describe('withoutRefusals', () => {
  const failure = (id: string, reason: string) => ({ id, reason, message: reason })
  it('drops every set’s refusal, whichever set’s sheet the token was given in, and keeps other failures', () => {
    const failures = { ltx: failure('ltx', 'ACCESS_DENIED'), gemma: failure('gemma', TOKEN_REFUSED), flux: failure('flux', 'DISK_SPACE') }
    const left = withoutRefusals(failures)
    expect(refusal(null, left.gemma)).toBeNull()
    expect(left).toEqual({ flux: failures.flux })
  })
})

describe('setFailure', () => {
  const listed = { id: 'qwen3-4b', reason: 'DISK_SPACE', message: 'no room on the server' }
  const own = { id: 'qwen3-4b', reason: 'NOT_FOUND', message: 'this page saw it fail' }
  const missing = { state: 'MISSING' as const, downloading: false }
  it('is this page\'s own pull\'s failure first, else the one the server lists, unless it downloads again', () => {
    expect(setFailure({ ...missing, failure: listed }, own)).toBe(own)
    expect(setFailure({ ...missing, failure: listed }, undefined)).toBe(listed)
    expect(setFailure({ ...missing, downloading: true, failure: listed }, undefined)).toBeNull()
    expect(setFailure(missing, undefined)).toBeNull()
  })
  it('is none the server listed while this page pulls it, before any progress comes', () => {
    expect(setFailure({ ...missing, failure: listed }, undefined, true)).toBeNull()
    expect(setFailure({ ...missing, failure: listed }, own, true)).toBe(own)
  })
  it('is none once the set is all there, got by another client since', () => {
    expect(setFailure({ ...missing, state: 'PRESENT', failure: null }, own)).toBeNull()
  })
})

describe('a set\'s state, failed or under way', () => {
  const listed = { id: 'qwen3-4b', reason: 'DISK_SPACE', message: 'no room on the server' }
  const shown = (s: CatalogueSet, p: PullProgress | null, own: PullFailure | undefined, pulling: boolean) => setStateOf(s, setStage(s, p, own, pulling), p)
  it('says Failed for a failure the server lists, as for this page\'s own', () => {
    expect(shown(set({ failure: listed }), null, undefined, false)).toEqual({ color: 'red', words: 'Failed', pulse: false })
    expect(shown(set({}), null, listed, false)).toEqual({ color: 'red', words: 'Failed', pulse: false })
  })
  it('says how it is going instead while this page pulls it, or progress comes', () => {
    expect(shown(set({ failure: listed }), null, undefined, true)).toEqual({ color: 'amber', words: 'Downloading…', pulse: true })
    expect(shown(set({ failure: listed }), progress({ fraction: 0.5 }), undefined, true).words).toBe('Downloading 50%')
    expect(shown(set({}), null, undefined, false)).toEqual({ color: 'off', words: 'Not downloaded', pulse: false })
  })
})

describe('Get models\' order and states (#213)', () => {
  const GB = 2 ** 30
  const part = (state: CatalogueSet['state'], size = -1, bytesOnDisk = 0) => ({ role: 'model', repo: 'o/r', file: `${state}.gguf`, state, size, bytesOnDisk })
  const downloading = set({ id: 'down', downloading: true })
  const partial = set({ id: 'partial', state: 'PARTIAL', bytesOnDisk: 1.2 * GB, parts: [part('PARTIAL', 4 * GB, 1.2 * GB), part('MISSING', 0.5 * GB)] })
  const some = set({ id: 'some', state: 'PARTIAL', bytesOnDisk: GB, parts: [part('PRESENT', GB, GB), part('MISSING')] })
  const failed = set({ id: 'failed', failure: { id: 'failed', reason: 'NOT_FOUND', message: 'gone' } })
  const rest = set({ id: 'rest' })
  const present = set({ id: 'present', state: 'PRESENT' })
  const stage = (s: CatalogueSet) => setStage(s, null, undefined, false)

  it('says where each set stands', () => {
    expect([downloading, partial, some, failed, rest, present].map(stage)).toEqual(['downloading', 'partial', 'some', 'failed', 'rest', 'rest'])
    expect(setStage(rest, null, undefined, true), 'asked for here, before any progress').toBe('downloading')
    expect(setStage(rest, progress({ fraction: 0.4 }), undefined, false)).toBe('downloading')
    expect(setStage(rest, null, { id: 'rest', reason: 'IO', message: 'x' }, false), 'its own pull failed').toBe('failed')
    expect(setStage(set({ state: 'PARTIAL', bytesOnDisk: 5 }), null, undefined, false), 'part way, its parts not said').toBe('partial')
  })

  it('lists what is in flight or incomplete first: downloading, part way, partly there, failed, then the rest in the order given', () => {
    const rest2 = set({ id: 'rest2' })
    expect(orderSets([rest, failed, some, present, partial, rest2, downloading], stage).map(s => s.id))
      .toEqual(['down', 'partial', 'some', 'failed', 'rest', 'present', 'rest2'])
  })

  it('pulses the light only while a set downloads, its words saying the state either way', () => {
    expect(setStateOf(downloading, 'downloading', progress({ fraction: 0.42 }))).toEqual({ color: 'amber', words: 'Downloading 42%', pulse: true })
    expect(setStateOf(partial, 'partial', null)).toEqual({ color: 'amber', words: 'Partial, 1.20 GB of 4.50 GB', pulse: false })
    expect(setStateOf(some, 'some', null)).toEqual({ color: 'amber', words: '1 of 2 files', pulse: false })
    expect(setStateOf(failed, 'failed', null)).toEqual({ color: 'red', words: 'Failed', pulse: false })
    expect(setStateOf(rest, 'rest', null)).toEqual({ color: 'off', words: 'Not downloaded', pulse: false })
    expect(setStateOf(present, 'rest', null)).toEqual({ color: 'green', words: 'Downloaded', pulse: false })
  })

  it('says what has arrived of a partial set when its whole size isn\'t known', () => {
    const unknown = set({ state: 'PARTIAL', bytesOnDisk: GB, parts: [part('PARTIAL', -1, GB)] })
    expect(setStateOf(unknown, 'partial', null).words).toBe('Partial, 1.00 GB so far')
  })

  it('offers Cancel, Resume, Get or Retry as the set stands, and nothing once it is all there', () => {
    expect([downloading, partial, some, failed, rest, present].map(s => setAction(s, stage(s)))).toEqual(['Cancel', 'Resume', 'Get', 'Retry', 'Get', null])
  })
})
