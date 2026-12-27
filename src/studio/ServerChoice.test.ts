import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Model, Placement } from './api'
import { askBefore, choiceNote, focusBack, listed, onShared, serverChoiceStore, ServerSettings, ServerSettingsView, stoppedIn, switchAsk, whatGoes } from './ServerChoice'
import type { ServerChoiceState } from './ServerChoice'

const model = (m: Partial<Model>): Model => ({
  id: 'chat:q', kind: 'chat', name: 'Qwen3 8B', engine: 'llama.cpp', available: true, sizeBytes: 1, parts: [], defaults: {},
  loaded: false, inUse: false, loading: false, lastUsed: null, loadSeconds: null, stub: false, license: null, ...m,
})
const state = (s: Partial<ServerChoiceState> = {}): ServerChoiceState => ({ choice: 'shared', engine: 'shared', by: 'settings', busy: false, message: '', seq: 1, ...s })
/** The backend's placement on the shared server, which alone says whether it is stopped. */
const shared = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: 'http://127.0.0.1:54154', provided: false, valid: true, problem: null, local: 'off', features: {}, shared: true, ...p,
})
/** Each placement a window may have: stopped, said not to be or not said, and not read yet (undefined) or unreadable (null). */
const PLACEMENTS: [string, Placement | null | undefined, boolean][] = [
  ['stopped: true', shared({ stopped: true }), true],
  ['stopped: false', shared({ stopped: false }), false],
  ['stopped absent', shared(), false],
  ['not read yet', undefined, false],
  ['unreadable', null, false],
]

describe('stoppedIn', () => {
  it('is stopped only when the placement says stopped: true', () => {
    for (const [name, p, stopped] of PLACEMENTS) expect([name, stoppedIn(p)]).toEqual([name, stopped])
  })
})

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

describe('choiceNote', () => {
  it('says who chose what runs, when it isn\'t this choice, and that the shared server is stopped', () => {
    expect(choiceNote(state({ by: 'environment', engine: 'server' }), false)).toContain('FORNAX_STUDIO_ENGINE')
    expect(choiceNote(state({ by: 'fornax-server', engine: 'studio' }), false)).toContain('FORNAX_SERVER')
    for (const [name, p, stopped] of PLACEMENTS) {
      expect([name, choiceNote(state(), stoppedIn(p))]).toEqual([name, stopped ? 'The shared server is stopped. Start it with Start server in Memory.' : null])
    }
  })

  it('is on the shared server only when chosen and the placement doesn\'t say it is stopped', () => {
    for (const [name, p, stopped] of PLACEMENTS) expect([name, onShared(state(), stoppedIn(p))]).toEqual([name, !stopped])
    expect(onShared(state({ engine: 'studio' }), false)).toBe(false)
  })
})

describe('askBefore', () => {
  const loaded = async () => [model({ loaded: true, inUse: true })]
  const own = state({ choice: 'private', engine: 'studio' })
  const down = () => Promise.reject(new Error('timed out'))

  it('asks by what the backend says is loaded and running', async () => {
    expect((await askBefore('shared', own, false, loaded))?.message).toBe('This will unload Qwen3 8B. This will stop the running chat.')
    expect(await askBefore('private', state(), false, async () => [])).toBeNull()
  })

  it('asks when the backend can\'t say what is loaded or running', async () => {
    expect(await askBefore('shared', own, false, down)).toEqual({
      title: 'Switch to Shared?', message: 'Studio couldn’t check what is loaded or running. Switching may unload models and stop work.',
      confirmLabel: 'Switch to Shared', cancelLabel: 'Cancel',
    })
    expect((await askBefore('private', state(), false, down))?.message).toContain('may stop work Studio is running.')
  })

  it('reads nothing and asks nothing where the environment chooses, or with the shared server stopped', async () => {
    let read = 0
    const load = async () => { read++; return [model({ loaded: true })] }
    expect(await askBefore('private', state(), stoppedIn(shared({ stopped: true })), load)).toBeNull()
    expect(await askBefore('private', state({ by: 'environment' }), false, load)).toBeNull()
    expect(read).toBe(0)
  })

  it('leaving the shared server, asks first unless its placement says it is stopped: false, absent, or not known yet, it asks', async () => {
    const running = async () => [model({ inUse: true })]
    for (const [name, p, stopped] of PLACEMENTS) {
      const ask = await askBefore('private', state(), stoppedIn(p), running)
      expect([name, ask?.message ?? null]).toEqual([name, stopped ? null : 'This will stop the running chat, if it is Studio’s: other apps’ work on the shared server goes on.'])
    }
    // a placement stopped: true from before the newest change, its read again not answered: not known, so it asks
    expect((await askBefore('private', state(), undefined, running))?.message).toBe('This will stop the running chat, if it is Studio’s: other apps’ work on the shared server goes on.')
    // on Studio's own, a placement that says stopped (of a shared server Studio left) changes nothing
    expect((await askBefore('shared', state({ choice: 'private', engine: 'studio' }), true, running))?.message).toBe('This will stop the running chat.')
  })
})

describe('serverChoiceStore', () => {
  /** The desktop app as the store sees it: the state it answers, and a way to send a change as it would. */
  const app = (first: ServerChoiceState | null) => {
    let send: ((s: ServerChoiceState) => void) | null = null
    let asked = 0
    let heard = 0
    let answer: (s: ServerChoiceState | null) => void = () => {}
    const native = {
      serverChoice: () => { asked++; return new Promise<ServerChoiceState | null>(resolve => { answer = resolve }) },
      onServerChoice: (listener: (s: ServerChoiceState) => void) => { heard++; send = listener; return () => { send = null } },
    }
    return { native, send: (s: ServerChoiceState) => send?.(s), answer: () => answer(first), asked: () => asked, heard: () => heard, hearing: () => send != null }
  }

  it('asks once as something shows it, then shows what the app sends', async () => {
    const a = app(state({ seq: 1 }))
    const store = serverChoiceStore(() => a.native)
    expect(store.get()).toBeNull()
    let told = 0
    const off = store.subscribe(() => { told++ })
    const off2 = store.subscribe(() => {})
    expect([a.asked(), a.heard()]).toEqual([1, 1])
    a.answer()
    await Promise.resolve()
    expect(store.get()).toEqual(state({ seq: 1 }))
    a.send(state({ seq: 2, busy: true, message: 'Stopping the shared server…' }))
    expect(store.get()?.message).toBe('Stopping the shared server…')
    expect(told).toBe(2)
    off()
    off2()
    expect(a.hearing()).toBe(false)
  })

  it('keeps the newest: an answer to its first ask that comes after a change sent is older, and dropped', async () => {
    const a = app(state({ seq: 3 }))
    const store = serverChoiceStore(() => a.native)
    store.subscribe(() => {})
    a.send(state({ seq: 4, message: 'Stopped the shared server.' }))
    a.answer()
    await Promise.resolve()
    expect(store.get()).toEqual(state({ seq: 4, message: 'Stopped the shared server.' }))
  })

  it('shows nothing in a browser, where there is no desktop app', () => {
    const store = serverChoiceStore(() => undefined)
    store.subscribe(() => {})
    expect(store.get()).toBeNull()
  })
})

describe('focusBack', () => {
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

  const view = (over: Partial<Parameters<typeof ServerSettingsView>[0]> = {}) => renderToStaticMarkup(createElement(ServerSettingsView, {
    state: state(), stopped: false, placement: null, desktop: true, asking: null, onChoose: () => {}, onCancel: () => {}, onConfirm: () => {}, ...over,
  }))

  it('shows the desktop app\'s state: the choice, and what the last change said', () => {
    const html = view({ state: state({ message: 'Now using the shared server' }) })
    expect(html).toContain('Where models run')
    expect(html).toMatch(/value="shared"[^>]*checked|checked[^>]*value="shared"/)
    expect(html).toContain('Now using the shared server')
    expect(html).not.toContain('disabled')
  })

  it('disables both cards while a change is under way, from either window', () => {
    const html = view({ state: state({ busy: true, message: 'Stopping the shared server…' }) })
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(2)
    expect(html).toContain('Stopping the shared server…')
  })

  it('says the shared server is stopped, and who chose, when it isn\'t this choice', () => {
    expect(view({ stopped: true })).toContain('Start it with Start server in Memory.')
    expect(view()).not.toContain('Start it with Start server in Memory.')
    expect(view({ state: state({ by: 'environment', engine: 'server' }) })).toContain('FORNAX_STUDIO_ENGINE')
  })

  it('shows nothing of the choice until the desktop app answers', () => {
    const html = view({ state: null })
    expect(html).not.toContain('Where models run')
    expect(html).toContain('role="status"')
  })
})
