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
    expect(gpuText([gpu(1 * GB, 8 * GB, 2 * GB, 16 * GB), gpu(1 * GB, 8 * GB, null, null)])).toMatch(/^GPU memory 4[.0]*\u00a0GB of 32[.0]*\u00a0GB$/)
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
    expect(heldPool(null, status)).toMatchObject({ state: 'loaded', text: expect.stringMatching(/^1 loaded · /) as string, where: 'On the server' })
    expect(heldPool('HTTP 502', status)).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })
  it('the widget doesn\'t size what the server doesn\'t, nor say nothing is loaded when it couldn\'t list the models', () => {
    const sized = (id: string, sizeBytes: number) => ({ ...model(id, true), sizeBytes })
    const status = (problem: string | null, ...models: Model[]) => ({ server: 'https://fornax.example:8443', problem, loadedBytes: 0, models }) as unknown as Status
    expect(heldPool(null, status(null, sized('a', 2048), sized('b', 1024))).text).toBe('2 loaded · about 3.00\u00a0KB')
    expect(heldPool(null, status(null, sized('a', 2048), sized('b', -1))).text).toBe('2 loaded · —')
    expect(heldPool(null, status('can\'t reach the server'))).toEqual({ state: 'down', text: 'Couldn\'t list the server\'s models' })
    expect(heldPool(null, { ...status('the server set in Settings is not a URL'), server: null })).toEqual({ state: 'down', text: 'Couldn\'t list the server\'s models' })
    expect(heldPool('HTTP 502', status('can\'t reach the server'))).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })
  it('the widget gives what the server says loaded models hold of its memory, with their files\' size as the detail', () => {
    const held = (id: string, sizeBytes: number, residentBytes?: number) => ({ ...model(id, true), sizeBytes, residentBytes })
    const status = (...models: Model[]) => ({ server: 'https://fornax.example:8443', problem: null, loadedBytes: 0, models }) as unknown as Status
    expect(heldPool(null, status(held('a', 1024, 3072)))).toEqual({ state: 'loaded', text: '1 loaded · 3.00\u00a0KB', where: 'On the server', detail: 'Files on disk: 1.00\u00a0KB' })
    expect(heldPool(null, status(held('a', 1024, 3072), held('b', 1024, 0))).text).toBe('2 loaded · about 4.00\u00a0KB')
    expect(heldPool(null, status(held('a', 1024, 0))), 'a server that doesn\'t say: the files, as an estimate').toEqual({ state: 'loaded', text: '1 loaded · about 1.00\u00a0KB', where: 'On the server' })
    expect(heldPool(null, status(held('a', -1, 3072))), 'what it holds, though its files aren\'t sized').toEqual({ state: 'loaded', text: '1 loaded · 3.00\u00a0KB', where: 'On the server' })
    expect(heldPool(null, status(held('a', -1, 3072), held('b', -1, 0))).text).toBe('2 loaded · —')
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

describe('the widget\'s words, at Desk\'s widget width (#167)', () => {
  it('keeps the title short and says where it is held under it: on a server, "On the server"; on this computer, nothing', () => {
    expect(pool(null, 0, 0, true)).toEqual({ state: 'idle', text: 'Nothing loaded', where: 'On the server' })
    expect(pool(null, 3, 5 * GB, true, true)).toEqual({ state: 'loaded', text: '3 loaded · about 5.00\u00a0GB', where: 'On the server' })
    expect(pool(null, 0, 0)).not.toHaveProperty('where')
    expect(pool(null, 2, 3 * GB)).toEqual({ state: 'loaded', text: '2 loaded · 3.00\u00a0GB' })
    for (const shown of [pool(null, 0, 0, true), pool(null, 12, 123 * GB, true, true)]) expect(shown.text).not.toMatch(/server/i)
  })
  it('never splits a figure from its unit, in the GPU line either', () => {
    const line = gpuText([gpu(4.33 * GB, 48 * GB, 0, 16.7 * GB)]) ?? ''
    expect(line).toMatch(/^GPU memory [\d.]+\u00a0GB of [\d.]+\u00a0GB$/)
    expect(line).not.toMatch(/\d (B|KB|MB|GB|TB)\b/)
  })
})
