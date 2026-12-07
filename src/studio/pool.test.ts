import { describe, expect, it } from 'vitest'
import type { Model, Status } from './api'
import { gpuText, loadedModels, pool } from './pool'

const model = (id: string, loaded: boolean, stub = false) => ({ id, loaded, stub }) as Model
const gpu = (vramUsed: number | null, vramTotal: number | null, gttUsed: number | null, gttTotal: number | null) => ({ card: 'card0', vramUsed, vramTotal, gttUsed, gttTotal })
const GB = 1024 ** 3

describe('memory', () => {
  it('says what is loaded, or that the backend is down', () => {
    expect(pool(null, 0, 0)).toEqual({ state: 'idle', text: 'Nothing loaded' })
    expect(pool(null, 2, 3e9)).toMatchObject({ state: 'loaded', text: expect.stringMatching(/^2 loaded · /) as string })
    expect(pool('HTTP 502', 2, 3e9)).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })
  it('counts the models that are loaded, and no stub', () => {
    expect(loadedModels(null)).toEqual([])
    const status = { models: [model('a', true), model('b', false), model('c', true, true)] } as unknown as Status
    expect(loadedModels(status).map(m => m.id)).toEqual(['a'])
  })
  it('adds up the cards\' memory of both kinds', () => {
    expect(gpuText([gpu(1 * GB, 8 * GB, 2 * GB, 16 * GB), gpu(1 * GB, 8 * GB, null, null)])).toMatch(/^GPU memory 4[.0]* GB of 32[.0]* GB$/)
  })
  it('says nothing of a GPU whose driver doesn\'t tell', () => {
    expect(gpuText([])).toBeNull()
    expect(gpuText([gpu(null, null, null, null)])).toBeNull()
  })
})

describe('with a server', () => {
  it('nothing is loaded on this computer: the models listed are the server\'s', () => {
    expect(loadedModels({ server: 'https://fornax.example:8443', models: [model('chat:q', true)] } as unknown as Status)).toEqual([])
  })
})
