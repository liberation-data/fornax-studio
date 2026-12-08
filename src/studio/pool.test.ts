import { describe, expect, it } from 'vitest'
import type { Model, Status } from './api'
import { gpuText, heldModels, heldPool, loadedModels, pool } from './pool'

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
  it('the widget holds what is loaded on the server, as the Models window lists it', () => {
    const status = { server: 'https://fornax.example:8443', loadedBytes: 0, models: [model('chat:q', true), model('image:z', false)] } as unknown as Status
    expect(heldModels(status).map(m => m.id)).toEqual(['chat:q'])
    expect(heldPool(null, status)).toMatchObject({ state: 'loaded', text: expect.stringMatching(/^1 loaded on the server · /) as string })
    expect(heldPool('HTTP 502', status)).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })
  it('the widget doesn\'t size what the server doesn\'t, nor say nothing is loaded when it couldn\'t list the models', () => {
    const sized = (id: string, sizeBytes: number) => ({ ...model(id, true), sizeBytes })
    const status = (problem: string | null, ...models: Model[]) => ({ server: 'https://fornax.example:8443', problem, loadedBytes: 0, models }) as unknown as Status
    expect(heldPool(null, status(null, sized('a', 2048), sized('b', 1024))).text).toBe('2 loaded on the server · about 3.00 KB')
    expect(heldPool(null, status(null, sized('a', 2048), sized('b', -1))).text).toBe('2 loaded on the server · —')
    expect(heldPool(null, status('can\'t reach the server'))).toEqual({ state: 'down', text: 'Couldn\'t list the server\'s models' })
    expect(heldPool(null, { ...status('the server set in Settings is not a URL'), server: null })).toEqual({ state: 'down', text: 'Couldn\'t list the server\'s models' })
    expect(heldPool('HTTP 502', status('can\'t reach the server'))).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })
  it('the widget gives what the server says loaded models hold of its memory, with their files\' size as the detail', () => {
    const held = (id: string, sizeBytes: number, residentBytes?: number) => ({ ...model(id, true), sizeBytes, residentBytes })
    const status = (...models: Model[]) => ({ server: 'https://fornax.example:8443', problem: null, loadedBytes: 0, models }) as unknown as Status
    expect(heldPool(null, status(held('a', 1024, 3072)))).toEqual({ state: 'loaded', text: '1 loaded on the server · 3.00 KB', detail: 'Files on disk: 1.00 KB' })
    expect(heldPool(null, status(held('a', 1024, 3072), held('b', 1024, 0))).text).toBe('2 loaded on the server · about 4.00 KB')
    expect(heldPool(null, status(held('a', 1024, 0))), 'a server that doesn\'t say: the files, as an estimate').toEqual({ state: 'loaded', text: '1 loaded on the server · about 1.00 KB' })
    expect(heldPool(null, status(held('a', -1, 3072))), 'what it holds, though its files aren\'t sized').toEqual({ state: 'loaded', text: '1 loaded on the server · 3.00 KB' })
    expect(heldPool(null, status(held('a', -1, 3072), held('b', -1, 0))).text).toBe('2 loaded on the server · —')
  })
})

describe('on this computer', () => {
  it('the widget holds this computer\'s pool, as before', () => {
    const status = { loadedBytes: 3e9, models: [model('a', true), model('s', true, true)] } as unknown as Status
    expect(heldModels(status).map(m => m.id)).toEqual(['a'])
    expect(heldPool(null, status)).toMatchObject({ state: 'loaded', text: expect.stringMatching(/^1 loaded · /) as string })
    expect(heldPool(null, { loadedBytes: 0, models: [] } as unknown as Status)).toEqual({ state: 'idle', text: 'Nothing loaded' })
  })
})
