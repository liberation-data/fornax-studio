import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Model, Placement } from './api'
import { askBefore, changing, choiceNote, focusBack, isChanging, listed, onShared, ServerSettings, stillSaid, switchAsk, switchedWords, whatGoes } from './ServerChoice'
import type { ServerChoiceState } from './ServerChoice'

const model = (m: Partial<Model>): Model => ({
  id: 'chat:q', kind: 'chat', name: 'Qwen3 8B', engine: 'llama.cpp', available: true, sizeBytes: 1, parts: [], defaults: {},
  loaded: false, inUse: false, loading: false, lastUsed: null, loadSeconds: null, stub: false, license: null, ...m,
})
const state = (s: Partial<ServerChoiceState> = {}): ServerChoiceState => ({ choice: 'shared', engine: 'shared', by: 'settings', held: false, ...s })

describe('whatGoes', () => {
  const models = [
    model({ id: 'chat:q', name: 'Qwen3 8B', loaded: true }),
    model({ id: 'video:ltx', kind: 'video', name: 'LTX-2.5', loaded: true, inUse: true }),
    model({ id: 'image:flux', kind: 'image', name: 'FLUX.2 [klein]', loading: true }),
    model({ id: 'vision:q', kind: 'vision', name: 'Qwen3 8B' , loaded: true }),
    model({ id: 'song:ace', kind: 'song', name: 'ACE-Step 1.5' }),
  ]

  it('leaving Studio\'s own, names every model loaded or loading, once, and the work running', () => {
    expect(whatGoes(false, models)).toEqual({ unload: ['Qwen3 8B', 'LTX-2.5', 'FLUX.2 [klein]'], stop: ['video'] })
  })

  it('leaving the shared server unloads nothing there: only the work running stops', () => {
    expect(whatGoes(true, models)).toEqual({ unload: [], stop: ['video'] })
    expect(whatGoes(true, [model({ loaded: true })])).toEqual({ unload: [], stop: [] })
  })
})

describe('switchAsk', () => {
  it('asks nothing when nothing would be lost', () => {
    expect(switchAsk('shared', false, { unload: [], stop: [] })).toBeNull()
  })

  it('names what goes, and Cancel is the other button, with the switch repeated on the action', () => {
    expect(switchAsk('shared', false, { unload: ['Qwen3 8B', 'LTX-2.5'], stop: ['video'] })).toEqual({
      title: 'Switch to Shared?',
      message: 'This will unload Qwen3 8B and LTX-2.5. This will stop the running video.',
      confirmLabel: 'Switch to Shared',
      cancelLabel: 'Cancel',
    })
    const ask = switchAsk('private', true, { unload: [], stop: ['chat'] })
    expect(ask?.title).toBe('Switch to Private?')
    expect(ask?.message).toBe('This will stop the running chat, if it is Studio’s: other apps’ work on the shared server goes on.')
  })

  it('lists as a sentence does', () => {
    expect(listed(['a'])).toBe('a')
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c')
  })
})

describe('switchedWords', () => {
  it('says the change took effect, either way', () => {
    expect(switchedWords(state())).toBe('Now using the shared server')
    expect(switchedWords(state({ choice: 'private', engine: 'studio' }))).toBe('Now using Studio’s own server')
    expect(switchedWords(state({ held: true }))).toBe('The shared server is stopped')
  })

  it('says why the backend didn\'t start again, and where the environment chooses, that it does', () => {
    expect(switchedWords(state({ failed: 'Fornax needs Java 25.' }))).toContain('didn’t start again: Fornax needs Java 25.')
    expect(switchedWords(state({ by: 'environment', engine: 'server' }))).toContain('FORNAX_STUDIO_ENGINE')
    expect(choiceNote(state({ by: 'fornax-server', engine: 'studio' }))).toContain('FORNAX_SERVER')
    expect(choiceNote(state())).toBeNull()
  })

  it('is on the shared server only when chosen and not held off it', () => {
    expect(onShared(state())).toBe(true)
    expect(onShared(state({ held: true }))).toBe(false)
    expect(onShared(state({ engine: 'studio' }))).toBe(false)
  })
})

describe('askBefore', () => {
  const loaded = async () => [model({ loaded: true, inUse: true })]
  const own = state({ choice: 'private', engine: 'studio' })
  const down = () => Promise.reject(new Error('timed out'))

  it('asks by what the backend says is loaded and running', async () => {
    expect((await askBefore('shared', own, loaded))?.message).toBe('This will unload Qwen3 8B. This will stop the running chat.')
    expect(await askBefore('private', state(), async () => [])).toBeNull()
  })

  it('asks when the backend can\'t say what is loaded or running', async () => {
    expect(await askBefore('shared', own, down)).toEqual({
      title: 'Switch to Shared?', message: 'Studio couldn’t check what is loaded or running. Switching may unload models and stop work.',
      confirmLabel: 'Switch to Shared', cancelLabel: 'Cancel',
    })
    expect((await askBefore('private', state(), down))?.message).toContain('may stop work Studio is running.')
  })

  it('reads nothing and asks nothing where the environment chooses, or held off the shared server', async () => {
    let read = 0
    const load = async () => { read++; return [model({ loaded: true })] }
    expect(await askBefore('private', state({ held: true }), load)).toBeNull()
    expect(await askBefore('private', state({ by: 'environment' }), load)).toBeNull()
    expect(read).toBe(0)
  })
})

describe('across windows', () => {
  it('is busy for every window until the change is over, however it ends', async () => {
    const made = changing(async () => { expect(isChanging()).toBe(true) })
    expect(isChanging()).toBe(true)
    await made
    expect(isChanging()).toBe(false)
    await expect(changing(() => Promise.reject(new Error('gone')))).rejects.toThrow('gone')
    expect(isChanging()).toBe(false)
  })

  it('drops what a window said once another change is made', () => {
    const then = state()
    const said = { words: 'Now using the shared server', of: then }
    expect(stillSaid(said, then, false)).toBe(said.words)
    expect(stillSaid(said, state({ held: true }), false)).toBe('')
    expect(stillSaid(said, state({ held: true }), true)).toBe(said.words)
  })

  it('tells Settings that the shared server is stopped', () => {
    expect(choiceNote(state({ held: true }))).toBe('The shared server is stopped. Start it with Start server in Memory.')
  })

  it('gives focus back only when it was lost to the page', () => {
    let focused = 0
    const to = { focus: () => { focused++ } }
    const page = {}
    focusBack(to, {}, page)
    expect(focused).toBe(0)
    focusBack(to, page, page)
    focusBack(to, null, page)
    expect(focused).toBe(2)
  })
})

describe('ServerSettings', () => {
  const placement = (p: Partial<Placement> = {}): Placement => ({
    placement: 'server', server: 'http://127.0.0.1:54154', provided: false, valid: true, problem: null, local: 'on', features: {}, ...p,
  })

  it('has no choice in a browser, and tells of a server running in the backend', () => {
    const inProcess = renderToStaticMarkup(createElement(ServerSettings, { placement: placement({ inProcess: true }) }))
    expect(inProcess).toContain('Copy address')
    expect(inProcess).not.toContain('Where models run')
    const none = renderToStaticMarkup(createElement(ServerSettings, { placement: placement() }))
    expect(none).not.toContain('Copy address')
    expect(none).not.toContain('role="status"')
  })
})
