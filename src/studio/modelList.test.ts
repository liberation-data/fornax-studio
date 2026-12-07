import { describe, expect, it } from 'vitest'
import type { Model, PullProgress } from './api'
import { modelDetail, modelState, sizeWords, unavailableWords } from './modelList'

const SERVER = 'https://fornax.example:8443'
const m = (extra: Partial<Model> = {}) => ({
  id: 'chat:x', kind: 'chat', name: 'x', engine: 'llama.cpp', available: true, sizeBytes: 2048, loaded: false, inUse: false,
  loading: false, stub: false, license: null, loadSeconds: null, parts: [{ role: 'gguf', repo: 'org/x', file: 'x.gguf', present: true }], ...extra,
}) as Model
const progress = { fraction: 0.5, phase: 'DOWNLOADING', setBytesDone: 512, setBytesTotal: 1024, bytesPerSecond: 0, etaSeconds: null } as PullProgress

describe('a model\'s state', () => {
  it('is its download\'s first: under way (with how far, when known), or failed', () => {
    expect(modelState(m({ available: false, download: { state: 'downloading', progress } }), false)).toEqual({ color: 'amber', words: 'Downloading 50%' })
    expect(modelState(m({ available: false, download: { state: 'downloading', progress: null } }), false)).toEqual({ color: 'amber', words: 'Downloading…' })
    expect(modelState(m({ available: false, download: { state: 'failed', code: 'x', message: null } }), false)).toEqual({ color: 'red', words: 'Download failed' })
  })
  it('is otherwise as before: missing files, loading, working, loaded, or in the cache', () => {
    expect(modelState(m({ available: false }), false).words).toBe('Missing files')
    expect(modelState(m(), true).words).toBe('Loading…')
    expect(modelState(m({ loaded: true, inUse: true }), false).words).toBe('Working')
    expect(modelState(m({ loaded: true }), false).words).toBe('Loaded')
    expect(modelState(m(), false).words).toBe('In the cache')
  })
  it('on a server, not loaded rather than in the cache', () => expect(modelState(m(), false, SERVER).words).toBe('Not loaded'))
})

describe('what a row says under its name', () => {
  it('here: its files, or what is missing', () => {
    expect(modelDetail(m(), null)).toBe('org/x · x.gguf')
    expect(modelDetail(m({ available: false, parts: [{ role: 'gguf', repo: 'org/x', file: 'x.gguf', present: false }] }), null)).toBe('Missing: org/x x.gguf')
  })
  it('on a server: where it is, its download\'s progress, or its failure in the server\'s words', () => {
    expect(modelDetail(m({ parts: [] }), SERVER)).toBe(`On ${SERVER}`)
    expect(modelDetail(m({ download: { state: 'downloading', progress } }), SERVER)).toBe('512 B of 1.00 KB')
    expect(modelDetail(m({ download: { state: 'downloading', progress: null } }), SERVER)).toBe(`Downloading to ${SERVER}…`)
    expect(modelDetail(m({ download: { state: 'failed', code: 'hub_access_denied', message: 'no access' } }), SERVER)).toBe(`Its download on ${SERVER} failed: no access`)
    expect(modelDetail(m({ download: { state: 'failed', code: null, message: null } }), SERVER)).toBe(`Its download on ${SERVER} failed`)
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
    expect(sizeWords(2048)).toBe('2.00 KB')
  })
})
