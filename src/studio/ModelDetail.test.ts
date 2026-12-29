import { Button, Toggle } from '@liberation-data/desk/react'
import { createElement, isValidElement } from 'react'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Model } from './api'
import { VIDEO_NEEDS_PRIVATE } from './modelActions'
import type { ModelActions } from './modelActions'
import { AnatomySmall } from './Anatomy'
import { ModelDetail, PinMark, heldWords } from './ModelDetail'
import type { DetailActions } from './ModelDetail'
import { groupModels } from './modelGroups'

const SERVER = 'https://fornax.example:8443'
const HERE: ModelActions = { load: true, pin: false, note: null }
const THERE: ModelActions = { load: true, pin: true, note: null }
const model = (id: string, name: string, extra: Partial<Model> = {}) => ({
  id, name, kind: 'chat', engine: 'llama.cpp', available: true, sizeBytes: 1024, parts: [{ role: 'model', repo: `org/${id}`, file: 'f.gguf', present: true }],
  loaded: false, inUse: false, loading: false, stub: false, license: null, loadSeconds: null, ...extra,
}) as Model
const quiet: DetailActions = { load: () => {}, unload: () => {}, pin: () => {}, size: () => {}, ask: () => {}, anatomy: () => {} }

type Props = Parameters<typeof ModelDetail>[0]
const props = (models: Model[], extra: Partial<Props> = {}): Props => ({
  group: groupModels(models)[0]!, server: null, can: HERE, pending: new Set(), failures: new Map(), idle: null, act: quiet, ...extra,
})
const drawn = (models: Model[], extra: Partial<Props> = {}) => renderToStaticMarkup(createElement(ModelDetail, props(models, extra)))

/** The detail's controls in order: Load or Unload with "disabled" and its title, and the pin switch, on or off. */
const controls = (html: string) =>
  [...html.matchAll(/(<span title="([^"]*)">)?(<button[^>]*>)(Load…|Load|Unload)<|<button type="button" role="switch"[^>]*aria-checked="(true|false)"[^>]*>/g)]
    .map(m => (m[5] !== undefined
      ? `Pinned ${m[5] === 'true' ? 'on' : 'off'}${/\bdisabled\b/.test(m[0]) ? ' disabled' : ''}`
      : `${m[4]}${/\bdisabled\b/.test(m[3] ?? '') ? ' disabled' : ''}${m[2] ? ` (${m[2]})` : ''}`))

/**
 * Presses every button and turns every switch in the detail (a switch to the other side), as its own components draw
 * them; returns what each said.
 */
const press = (models: Model[], extra: Partial<Props> = {}) => {
  const said: string[] = []
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!isValidElement<{ children?: ReactNode }>(node)) return
    if (node.type === Button) {
      const p = node.props as { onClick: () => void; children: ReactNode }
      said.push(String(p.children))
      p.onClick()
      return
    }
    if (node.type === AnatomySmall) {
      said.push('Anatomy plate')
      ;(node.props as { onOpen: () => void }).onOpen()
      return
    }
    if (node.type === Toggle) {
      const p = node.props as { checked: boolean; onChange: (on: boolean) => void }
      said.push(`Pinned ${p.checked ? 'off' : 'on'}`)
      p.onChange(!p.checked)
      return
    }
    // the detail's own parts are drawn here; Desk's are left whole
    if (typeof node.type === 'function' && ['KindRow', 'Fact'].includes(node.type.name)) return walk((node.type as (p: unknown) => unknown)(node.props))
    walk(node.props.children)
  }
  walk(ModelDetail(props(models, extra)))
  return said
}

describe('a model\'s detail', () => {
  it('says what the model is: kind, engine, its files here or the server it runs on, licence, size and memory', () => {
    const here = drawn([model('chat:qwen', 'Qwen3 0.6B', { license: 'CC BY-NC 4.0', sizeBytes: 2 * 1024 ** 3 })])
    expect(here).toContain('<h3 class="studio-model-detail-title">Qwen3 0.6B</h3>')
    expect(here).toContain('<dt class="desk-text-muted">Kind</dt><dd>Chat</dd>')
    expect(here).toContain('<dt class="desk-text-muted">Engine</dt><dd>llama.cpp</dd>')
    expect(here).toContain('<dt class="desk-text-muted">Files</dt><dd>org/chat:qwen · f.gguf</dd>')
    expect(here).toContain('<dt class="desk-text-muted">Licence</dt>')
    expect(here).toContain('<dt class="desk-text-muted">Size</dt><dd>2.00 GB</dd>')
    expect(here).not.toContain('>Memory<')
    const there = drawn([model('chat:qwen', 'Qwen3 0.6B', { parts: [], loaded: true, residentBytes: 1536 * 1024 ** 2, pinned: true })], { server: SERVER, can: THERE })
    // the title bar names the server every model listed runs on (fornax-studio#236), so the detail doesn't
    expect(there).not.toContain('Runs on')
    expect(there).not.toContain(SERVER)
    expect(there).not.toContain('>Files<')
    expect(there).toContain('<dt class="desk-text-muted">Memory</dt><dd>1.50 GB</dd>')
    expect(there).toContain('aria-label="Pinned"')
  })

  it('badges a stub, whichever of its kinds is the stub', () => {
    expect(drawn([model('chat:a', 'a', { stub: true })])).toContain('<span class="studio-badge">stub</span>')
    expect(drawn([model('chat:a', 'a'), model('vision:a', 'a', { kind: 'vision', stub: true })])).toContain('<span class="studio-badge">stub</span>')
    expect(drawn([model('chat:a', 'a')])).not.toContain('studio-badge')
  })

  it('reads what Studio keeps about the model, once for all its kinds (fornax-studio#191)', () => {
    const html = drawn([model('chat:vl', 'VL'), model('vision:vl', 'VL', { kind: 'vision' })])
    expect(html.match(/Reading what Studio keeps about it…/g)).toHaveLength(1)
  })

  it('says a kind no window here runs is on the server for its other apps', () => {
    expect(drawn([model('speech:kokoro', 'Kokoro', { kind: 'speech', parts: [] })], { server: SERVER }))
      .toContain('<dt class="desk-text-muted">Used by</dt><dd>The server’s other apps</dd>')
    expect(drawn([model('chat:qwen', 'Qwen3 0.6B', { parts: [] })], { server: SERVER })).not.toContain('Used by')
  })

  it('says the reference a server serves a model as, where its title isn\'t it (fornax-studio#107)', () => {
    expect(drawn([model('chat:acme/x-GGUF:Q4_K_M', 'X', { parts: [] })], { server: SERVER }))
      .toContain('<dt class="desk-text-muted">Served as</dt><dd>acme/x-GGUF:Q4_K_M</dd>')
    expect(drawn([model('chat:qwen3-0.6b', 'Qwen3 0.6B', { parts: [] })], { server: SERVER })).not.toContain('Served as')
  })

  it('gives each kind of a set its own light, words and actions, under the kind\'s name (fornax-studio#187)', () => {
    const html = drawn([model('chat:vl', 'VL', { loaded: true }), model('vision:vl', 'VL', { kind: 'vision' })], { server: SERVER, can: THERE })
    expect(html).toContain('<dd>Chat, Vision</dd>')
    expect(html).toContain('<h4 class="studio-model-kind-title">Chat</h4>')
    expect(html).toContain('<h4 class="studio-model-kind-title">Vision</h4>')
    expect(controls(html)).toEqual(['Unload', 'Pinned off', 'Load', 'Pinned off'])
    // one kind has no heading of its own
    expect(drawn([model('chat:a', 'a')])).not.toContain('studio-model-kind-title')
  })

  it('fills one Load at most, however many kinds can load, and fills Unload in the danger colour (#262)', () => {
    const intents = (html: string) => [...html.matchAll(/data-intent="(\w+)"[^>]*>(Load…|Load|Unload)</g)].map(m => `${m[2]} ${m[1]}`)
    expect(intents(drawn([model('chat:vl', 'VL'), model('vision:vl', 'VL', { kind: 'vision' })]))).toEqual(['Load default', 'Load normal'])
    // the first that can load now is the one filled
    expect(intents(drawn([model('chat:vl', 'VL', { loading: true }), model('vision:vl', 'VL', { kind: 'vision' })]))).toEqual(['Load normal', 'Load default'])
    expect(intents(drawn([model('chat:vl', 'VL', { loaded: true }), model('vision:vl', 'VL', { kind: 'vision' })]))).toEqual(['Unload destructive', 'Load default'])
  })

  it('says the state in words beside its light, with the context and load time of one loaded', () => {
    const html = drawn([model('chat:a', 'a', { loaded: true, contextLength: 32768, maxContextLength: 40960, loadSeconds: 2.5 })], { server: SERVER })
    expect(html).toContain('Loaded<span class="desk-text-muted"> · Context 32K of 40K</span>')
    expect(html).toContain(' · loaded in 2.5')
    expect(drawn([model('chat:a', 'a', { contextLength: 32768, maxContextLength: 40960 })], { server: SERVER })).not.toContain('Context')
  })

  it('loads and unloads this computer\'s models, with nothing to pin', () => {
    expect(controls(drawn([model('chat:a', 'a')]))).toEqual(['Load'])
    expect(controls(drawn([model('chat:a', 'a', { loaded: true })]))).toEqual(['Unload'])
  })

  it('loads, unloads, pins and unpins a server\'s models', () => {
    expect(controls(drawn([model('chat:a', 'a', { parts: [] })], { server: SERVER, can: THERE }))).toEqual(['Load', 'Pinned off'])
    expect(controls(drawn([model('chat:a', 'a', { loaded: true, pinned: true })], { server: SERVER, can: THERE }))).toEqual(['Unload', 'Pinned on'])
  })

  it('has no actions where the placement takes none', () => {
    expect(controls(drawn([model('chat:a', 'a')], { can: { load: false, pin: false, note: null } }))).toEqual([])
  })

  it('holds back Load and the pin, saying why, for a model still downloading or whose download failed; never Unpin', () => {
    const still = `Still downloading to ${SERVER}: load it once it is there`
    const down = drawn([model('chat:down', 'down', { available: false, download: { state: 'downloading', progress: null } })], { server: SERVER, can: THERE })
    expect(controls(down)).toEqual([`Load disabled (${still})`, 'Pinned off disabled'])
    // said in words too: a disabled button takes no focus, and its title isn't read out
    expect(down).toContain(`<p class="desk-text-caption desk-text-muted">${still}</p>`)
    expect(down).toContain(`Downloading to ${SERVER}…`)
    const failed = drawn([model('chat:fail', 'fail', { available: false, download: { state: 'failed', code: 'x', message: 'no room' }, pinned: true })], { server: SERVER, can: THERE })
    expect(controls(failed)).toEqual(['Load disabled (Its download failed: get it again to load it)', 'Pinned on'])
    expect(failed).toContain(`<p class="desk-text-caption studio-failure">Its download on ${SERVER} failed: no room</p>`)
  })

  it('holds back Load for one of this computer\'s models missing files', () => {
    expect(controls(drawn([model('chat:gone', 'gone', { available: false })]))).toEqual(['Load disabled (Some of its files aren’t here)'])
  })

  it('says a failed load in the backend\'s words', () => {
    const html = drawn([model('chat:a', 'a')], { failures: new Map([['chat:a', 'it doesn\'t fit']]) })
    expect(html).toContain('<p class="desk-text-caption studio-failure" role="alert">it doesn&#x27;t fit</p>')
  })

  it('holds the actions back while one is under way', () => {
    expect(controls(drawn([model('chat:a', 'a', { loaded: true })], { server: SERVER, can: THERE, pending: new Set(['chat:a']) })))
      .toEqual(['Unload disabled', 'Pinned off disabled'])
  })

  it('holds back Unload while a reply runs on the model, and Load and the pin while it loads', () => {
    expect(controls(drawn([model('chat:a', 'a', { loaded: true, inUse: true })], { server: SERVER, can: THERE }))).toEqual(['Unload disabled', 'Pinned off'])
    expect(controls(drawn([model('chat:a', 'a', { loading: true })], { server: SERVER, can: THERE }))).toEqual(['Load disabled', 'Pinned off disabled'])
  })

  it('says under the pin of one not loaded that takes a context size that it asks for one first', () => {
    const sized = { parts: [], takesContext: true, contextLength: 8192, maxContextLength: 40960 }
    const asks = 'Asks for a context size, then loads it'
    expect(drawn([model('chat:a', 'a', sized)], { server: SERVER, can: THERE })).toContain(asks)
    expect(drawn([model('chat:a', 'a', { ...sized, loaded: true })], { server: SERVER, can: THERE })).not.toContain(asks)
    expect(drawn([model('chat:a', 'a', { parts: [] })], { server: SERVER, can: THERE })).not.toContain(asks)
  })

  it('says how long an unpinned model stays loaded where it can be pinned', () => {
    expect(drawn([model('chat:a', 'a')], { server: SERVER, can: THERE, idle: '15 idle minutes' })).toContain('15 idle minutes')
    expect(drawn([model('chat:a', 'a')], { can: HERE, idle: '15 idle minutes' })).not.toContain('15 idle minutes')
  })
})

describe('a model\'s detail, pressed', () => {
  const acts = () => ({ load: vi.fn(), unload: vi.fn(), pin: vi.fn(), size: vi.fn(), ask: vi.fn(), anatomy: vi.fn() })
  const sized = (extra: Partial<Model> = {}) =>
    model('chat:qwen3-0.6b', 'Qwen3 0.6B', { parts: [], takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra })

  it('opens the model\'s anatomy in a window of its own, by its id and the name the detail says (#290)', () => {
    const act = acts()
    press([sized()], { act })
    expect(act.anatomy).toHaveBeenCalledWith('chat:qwen3-0.6b', 'Qwen3 0.6B')
  })

  it('asks which context size before it loads or pins one not loaded', () => {
    const act = acts()
    expect(press([sized()], { server: SERVER, can: THERE, act })).toEqual(['Anatomy plate', 'Load…', 'Pinned on'])
    expect(act.size).toHaveBeenNthCalledWith(1, 'chat:qwen3-0.6b', 'load')
    expect(act.size).toHaveBeenNthCalledWith(2, 'chat:qwen3-0.6b', 'pin')
    expect(act.load).not.toHaveBeenCalled()
    expect(act.pin).not.toHaveBeenCalled()
  })

  it('pins a loaded one with the context it has, and unloads one not pinned at once', () => {
    const act = acts()
    expect(press([sized({ loaded: true })], { server: SERVER, can: THERE, act })).toEqual(['Anatomy plate', 'Unload', 'Pinned on'])
    expect(act.unload).toHaveBeenCalledWith('chat:qwen3-0.6b')
    expect(act.pin).toHaveBeenCalledWith('chat:qwen3-0.6b', true)
    expect(act.ask).not.toHaveBeenCalled()
  })

  it('asks first before it unloads or unpins a pinned one (#97)', () => {
    const again = acts()
    expect(press([sized({ loaded: true, pinned: true })], { server: SERVER, can: THERE, act: again })).toEqual(['Anatomy plate', 'Unload', 'Pinned off'])
    expect(again.ask.mock.calls).toEqual([['chat:qwen3-0.6b', 'unload'], ['chat:qwen3-0.6b', 'unpin']])
    expect(again.unload).not.toHaveBeenCalled()
    expect(again.pin).not.toHaveBeenCalled()
    expect(again.size).not.toHaveBeenCalled()
  })

  it.each([
    ['embedding:qwen3-embedding-0.6b', 'embedding'],
    ['rerank:qwen3-reranker-0.6b', 'rerank'],
  ] as const)('loads and pins at once one that takes no size, by its id: %s', (id, kind) => {
    const act = acts()
    const served = model(id, id.slice(id.indexOf(':') + 1), { kind, parts: [], defaults: {} })
    expect(press([served], { server: SERVER, can: THERE, act })).toEqual(['Anatomy plate', 'Load', 'Pinned on'])
    expect(act.load).toHaveBeenCalledWith(id)
    expect(act.pin).toHaveBeenCalledWith(id, true)
    expect(act.size).not.toHaveBeenCalled()
    const loaded = acts()
    expect(press([{ ...served, loaded: true, pinned: true }], { server: SERVER, can: THERE, act: loaded })).toEqual(['Anatomy plate', 'Unload', 'Pinned off'])
    expect(loaded.ask.mock.calls).toEqual([[id, 'unload'], [id, 'unpin']])
  })
})

describe('what a row says beyond its state', () => {
  it('says a load the server was still doing when Studio stopped waiting, unless it failed', () => {
    const html = drawn([model('chat:a', 'a')], { server: SERVER, can: THERE, underway: new Set(['chat:a']) })
    expect(html).toContain(`Still under way on ${SERVER}: Studio stopped waiting`)
    expect(html).toContain('role="status"')
    const failed = drawn([model('chat:a', 'a')], { server: SERVER, can: THERE, underway: new Set(['chat:a']), failures: new Map([['chat:a', 'no room']]) })
    expect(failed).not.toContain('Still under way')
  })

  it('says why Unload or Pin is held back', () => {
    expect(heldWords({ loaded: true, inUse: true, loading: false, pinned: false }, null)).toBe('In use, so it can\'t be unloaded until that finishes.')
    expect(heldWords({ loaded: false, inUse: false, loading: true, pinned: false }, null)).toBe('It can be pinned once it has loaded.')
    expect(heldWords({ loaded: false, inUse: false, loading: true, pinned: false }, 'Not on this server')).toBeNull()
    expect(heldWords({ loaded: false, inUse: false, loading: true, pinned: true }, null)).toBeNull()
    expect(heldWords({ loaded: true, inUse: false, loading: false, pinned: false }, null)).toBeNull()
    const html = drawn([model('chat:a', 'a', { loaded: true, inUse: true })], { server: SERVER, can: THERE })
    expect(html).toContain('In use, so it can&#x27;t be unloaded until that finishes.')
  })

  it('says nothing of a pin where there is no Pin, as on this computer', () => {
    const html = drawn([model('chat:a', 'a', { loading: true })], { can: HERE })
    expect(html).not.toContain('pinned once')
    expect(drawn([model('chat:a', 'a', { loading: true })], { server: SERVER, can: THERE })).toContain('It can be pinned once it has loaded.')
  })
})

describe('the pin mark', () => {
  it('is a picture named Pinned, saying what pinning does', () => {
    const html = renderToStaticMarkup(createElement(PinMark))
    expect(html).toContain('role="img" aria-label="Pinned"')
    expect(html).toContain('title="Pinned: kept loaded until it is unpinned or unloaded"')
  })
})

describe('a model whose kind is held back where models run now (fornax-studio#359)', () => {
  const ltx = model('video:ltx', 'LTX-2.5', { kind: 'video' })
  const shared: ModelActions = { ...THERE, held: { video: VIDEO_NEEDS_PRIVATE } }

  it('is not available now, its Load off and Pin held, saying why in words under them', () => {
    const html = drawn([ltx], { server: 'http://127.0.0.1:54154', can: shared })
    expect(html).toContain('Not available now')
    expect(controls(html)).toEqual([`Load disabled (${VIDEO_NEEDS_PRIVATE})`, 'Pinned off disabled'])
    expect(html).toContain(`<p class="desk-text-caption desk-text-muted">${VIDEO_NEEDS_PRIVATE}</p>`)
  })

  it('loads as before where nothing holds it back (Private)', () => {
    const html = drawn([ltx], { can: HERE })
    expect(html).not.toContain(VIDEO_NEEDS_PRIVATE)
    expect(controls(html)).toEqual(['Load'])
  })
})
