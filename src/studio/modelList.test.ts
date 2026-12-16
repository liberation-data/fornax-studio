import { describe, expect, it } from 'vitest'
import type { Model, PullProgress } from './api'
import { listedAt, listedOn, listState, modelDetail, servedAs, serverAddress, pickerEmpty, readyOnServer, sizeWords, unavailableWords } from './modelList'

const SERVER = 'https://fornax.example:8443'
const m = (extra: Partial<Model> = {}) => ({
  id: 'chat:x', kind: 'chat', name: 'x', engine: 'llama.cpp', available: true, sizeBytes: 2048, loaded: false, inUse: false,
  loading: false, stub: false, license: null, loadSeconds: null, parts: [{ role: 'gguf', repo: 'org/x', file: 'x.gguf', present: true }], ...extra,
}) as Model
const progress = { fraction: 0.5, phase: 'DOWNLOADING', setBytesDone: 512, setBytesTotal: 1024, bytesPerSecond: 0, etaSeconds: null } as PullProgress

describe('a model\'s state', () => {
  it('is its download\'s first: under way (with how far, when known), or failed', () => {
    expect(listState(m({ available: false, download: { state: 'downloading', progress } }), false)).toEqual({ color: 'amber', words: 'Downloading 50%' })
    expect(listState(m({ available: false, download: { state: 'downloading', progress: null } }), false)).toEqual({ color: 'amber', words: 'Downloading…' })
    expect(listState(m({ available: false, download: { state: 'failed', code: 'x', message: null } }), false)).toEqual({ color: 'red', words: 'Download failed' })
  })
  it('is otherwise as before: missing files, loading, working, loaded, or in the cache', () => {
    expect(listState(m({ available: false }), false).words).toBe('Missing files')
    expect(listState(m(), true).words).toBe('Loading…')
    expect(listState(m({ loaded: true, inUse: true }), false).words).toBe('Working')
    expect(listState(m({ loaded: true }), false).words).toBe('Loaded')
    expect(listState(m(), false).words).toBe('In the cache')
  })
  it('on a server, not loaded rather than in the cache', () => expect(listState(m(), false, SERVER).words).toBe('Not loaded'))
})

describe('what a row says under its name', () => {
  it('here: its files, or what is missing', () => {
    expect(modelDetail(m(), null)).toBe('org/x · x.gguf')
    expect(modelDetail(m({ available: false, parts: [{ role: 'gguf', repo: 'org/x', file: 'x.gguf', present: false }] }), null)).toBe('Missing: org/x x.gguf')
  })
  it('on a server: where it is, its download\'s progress, or its failure in the server\'s words', () => {
    expect(modelDetail(m({ parts: [] }), SERVER)).toBe(`On ${SERVER}`)
    expect(modelDetail(m({ download: { state: 'downloading', progress } }), SERVER)).toBe('512\u00a0B of 1.00\u00a0KB')
    expect(modelDetail(m({ download: { state: 'downloading', progress: null } }), SERVER)).toBe(`Downloading to ${SERVER}…`)
    expect(modelDetail(m({ download: { state: 'failed', code: 'hub_access_denied', message: 'no access' } }), SERVER)).toBe(`Its download on ${SERVER} failed: no access`)
    expect(modelDetail(m({ download: { state: 'failed', code: null, message: null } }), SERVER)).toBe(`Its download on ${SERVER} failed`)
  })
  it('on a server, for a kind no window here runs: that it is there for the server\'s other apps', () => {
    for (const kind of ['embedding', 'speech', 'stems', 'rerank'] as const)
      expect(modelDetail(m({ kind, parts: [] }), SERVER)).toBe(`On ${SERVER}, for its other apps`)
    expect(modelDetail(m({ kind: 'image', parts: [] }), SERVER)).toBe(`On ${SERVER}`)
  })
})

describe('a picker', () => {
  it('says why it can\'t offer a model', () => {
    expect(unavailableWords(m({ download: { state: 'downloading', progress: null } }))).toBe('Still downloading: see Models')
    expect(unavailableWords(m({ download: { state: 'failed', code: null, message: null } }))).toBe('Its download failed: see Models')
    expect(unavailableWords(m())).toBe('Missing files: see Models')
  })
  it('gives a size it doesn\'t know as a dash', () => {
    expect(sizeWords(-1)).toBe('—')
    expect(sizeWords(2048)).toBe('2.00\u00a0KB')
  })
})

describe('a model added by reference, with a server', () => {
  it('is downloaded when the server lists it ready, case aside; not while it downloads there, nor when that failed', () => {
    const ready = readyOnServer({ models: [
      m({ id: 'chat:acme/Ready-GGUF:Q4_K_M' }),
      m({ id: 'chat:acme/down-GGUF:Q4_K_M', available: false, download: { state: 'downloading', progress: null } }),
      m({ id: 'chat:acme/fail-GGUF:Q4_K_M', available: false, download: { state: 'failed', code: 'hub_error', message: 'x' } }),
    ] })
    expect(ready('acme/Ready-GGUF:Q4_K_M')).toBe(true)
    expect(ready('acme/ready-gguf:q4_k_m')).toBe(true)
    expect(ready('acme/down-GGUF:Q4_K_M')).toBe(false)
    expect(ready('acme/fail-GGUF:Q4_K_M')).toBe(false)
    expect(ready('acme/other-GGUF:Q4_K_M')).toBe(false)
    expect(readyOnServer(null)('acme/Ready-GGUF:Q4_K_M')).toBe(false)
  })

  it('looks for an added model under the kind its lookup said, as the server names it, and under chat when it couldn\'t tell', () => {
    const ready = readyOnServer({ models: [m({ id: 'embedding:acme/Embed-GGUF:Q8_0', kind: 'embedding' })] })
    expect(ready('acme/Embed-GGUF:Q8_0', 'embedding')).toBe(true)
    expect(ready('acme/Embed-GGUF:Q8_0', null)).toBe(false)
    expect(ready('acme/Embed-GGUF:Q8_0')).toBe(false)
  })
})

describe('the chat model chosen first, with a server', () => {
  it('is the smallest the server sizes, before one it doesn\'t (-1)', async () => {
    const { defaultModel } = await import('./state')
    const models = [m({ id: 'chat:unsized', sizeBytes: -1 }), m({ id: 'chat:big', sizeBytes: 4096 }), m({ id: 'chat:small', sizeBytes: 1024 })]
    expect(defaultModel(models, 'chat')?.id).toBe('chat:small')
    expect(defaultModel([m({ id: 'chat:unsized', sizeBytes: -1 })], 'chat')?.id).toBe('chat:unsized')
  })
})

describe('where the list is', () => {
  it('is the server, by its address, or "the server" when the one set can\'t be used, else this computer\'s cache', () => {
    expect(listedOn({ server: SERVER, cacheRoot: null })).toBe(SERVER)
    expect(listedOn({ server: undefined, cacheRoot: null })).toBe('the server')
    expect(listedOn({ cacheRoot: '/cache' })).toBeNull()
    expect(pickerEmpty({ server: SERVER, cacheRoot: null })).toBe(`No models on ${SERVER}`)
    expect(pickerEmpty({ cacheRoot: null })).toBe('No models on the server')
    expect(pickerEmpty({ cacheRoot: '/cache' })).toBe('No models in the cache')
    expect(pickerEmpty(null)).toBe('Reading the models…')
  })
})

describe('the status, where Get models downloads to (fornax-studio#93)', () => {
  const SERVER = 'https://fornax.example:8443'
  const local = { server: null, cacheRoot: '/cache' }
  const remote = { server: SERVER, cacheRoot: null }
  const unusable = { server: null, cacheRoot: null }

  it('is the status when it lists that place', () => {
    expect(listedAt(local, null)).toBe(local)
    expect(listedAt(remote, SERVER)).toBe(remote)
    expect(listedAt(unusable, 'the server')).toBe(unusable)
  })

  it('is none when the status lists another place, or isn\'t read yet', () => {
    expect(listedAt(remote, null)).toBeNull()
    expect(listedAt(local, SERVER)).toBeNull()
    expect(listedAt(unusable, null)).toBeNull()
    expect(listedAt(remote, 'https://other.example')).toBeNull()
    expect(listedAt(null, null)).toBeNull()
  })
})

describe('a server model titled from its reference (fornax-studio#107)', () => {
  const ref = 'ggml-org/bge-m3-Q8_0-GGUF@9eba04c:bge-m3-q8_0.gguf'
  it('shows the whole reference after where it is, when the title isn\u2019t it', () => {
    expect(servedAs({ id: `embedding:${ref}`, name: 'bge-m3-q8_0' })).toBe(` \u00b7 ${ref}`)
  })
  it('adds nothing when the title is the reference, or the id is a catalogue set\u2019s, not a reference', () => {
    expect(servedAs({ id: 'embedding:bge-m3', name: 'bge-m3' })).toBe('')
    expect(servedAs({ id: 'x', name: 'x' })).toBe('')
    expect(servedAs({ id: 'chat:qwen3-0.6b', name: 'Qwen3 0.6B' })).toBe('')
  })
  it('shows a kept fine-tune\u2019s reference after its short name, and nothing where it is named by the reference (fornax4j#980)', () => {
    const tune = 'ltx-2.5-distilled+acme/ink-tune:q8_0'
    expect(servedAs({ id: `video:${tune}`, name: 'ink-tune' })).toBe(` \u00b7 ${tune}`)
    expect(servedAs({ id: `video:${tune}`, name: tune })).toBe('')
  })
})

describe('a server\'s address for the title bar (fornax-studio#236)', () => {
  it('is its host and port, without the scheme or a path', () => {
    expect(serverAddress('http://127.0.0.1:36599')).toBe('127.0.0.1:36599')
    expect(serverAddress('https://fornax.example/models')).toBe('fornax.example')
  })

  it('is none for no server, the hosted server with no address, or one that isn\'t a URL', () => {
    expect(serverAddress(null)).toBeNull()
    expect(serverAddress('the server')).toBeNull()
  })
})
