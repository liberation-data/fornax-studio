import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model, PickedKind, Status } from './api'
import { ModelPicker, ServerModeNotice, chosenWords, loadEstimate, modelState, pickerDetail, pickerOptions, pickerOrder, ranOnFigure, serverModeWords } from './parts'
import { VIDEO_NEEDS_PRIVATE, VIDEO_OFF } from './modelActions'

const { studio } = vi.hoisted(() => ({ studio: { current: {} as Record<string, unknown> } }))
vi.mock('./state', () => ({ useStudio: () => studio.current }))

const model = (id: string, more: Partial<Model> = {}): Model => ({
  id, kind: 'chat', name: id, engine: 'llama.cpp', available: true, sizeBytes: 4.1 * 2 ** 30, parts: [], defaults: {}, loaded: false,
  inUse: false, loading: false, lastUsed: null, loadSeconds: null, stub: false, license: null, ...more,
})

describe('modelState', () => {
  it('reads loaded, loading, or neither, and a load asked for as loading', () => {
    expect(modelState(model('a', { loaded: true }))).toBe('loaded')
    expect(modelState(model('a', { loading: true }))).toBe('loading')
    expect(modelState(model('a'))).toBe('unloaded')
    expect(modelState(model('a'), true)).toBe('loading')
    expect(modelState(model('a', { loaded: true }), true)).toBe('loaded')
  })
})

describe('pickerOrder', () => {
  it('puts the loaded first, then those loading, then the rest, each in its own order', () => {
    const models = [model('a'), model('b', { loading: true }), model('c', { loaded: true }), model('d'), model('e', { loaded: true }), model('f')]
    expect(pickerOrder(models, new Set(['f'])).map(m => m.id)).toEqual(['c', 'e', 'b', 'f', 'a', 'd'])
    expect(pickerOrder([model('a'), model('b')]).map(m => m.id)).toEqual(['a', 'b'])
  })
})

describe('pickerDetail', () => {
  it('says the size, then loaded, loading, or that it loads when used and about how long that took', () => {
    expect(pickerDetail(model('a', { loaded: true }))).toBe('4.10\u00a0GB · loaded')
    expect(pickerDetail(model('a', { loading: true, loadSeconds: 8 }))).toBe('4.10\u00a0GB · loading…')
    expect(pickerDetail(model('a'), true)).toBe('4.10\u00a0GB · loading…')
    expect(pickerDetail(model('a', { loadSeconds: 7.6 }))).toBe('4.10\u00a0GB · loads when used, about 8 s')
    expect(pickerDetail(model('a', { loadSeconds: 0.3 }))).toBe('4.10\u00a0GB · loads when used, about 1 s')
    expect(pickerDetail(model('a', { loadSeconds: 150 }))).toBe('4.10\u00a0GB · loads when used, about 3 min')
    expect(pickerDetail(model('a'))).toBe('4.10\u00a0GB · loads when used')
  })

  it('then says a stub, its licence and its traits', () => {
    expect(pickerDetail(model('a', { loaded: true, stub: true, license: 'CC BY-NC 4.0: no commercial use' }))).toBe('4.10\u00a0GB · loaded · stub · CC BY-NC 4.0')
  })
})

describe('chosenWords', () => {
  it('says loaded, loading with the time it took before, or when it loads', () => {
    expect(loadEstimate(null)).toBeNull()
    expect(chosenWords(model('a', { loaded: true, loadSeconds: 8 }), 'chat')).toBe('Loaded')
    expect(chosenWords(model('a', { loading: true, loadSeconds: 8 }), 'chat')).toBe('Loading… (about 8 s)')
    expect(chosenWords(model('a', { loading: true }), 'chat')).toBe('Loading…')
    expect(chosenWords(model('a'), 'chat', true)).toBe('Loading…')
    expect(chosenWords(model('a'), 'chat')).toBe('Not loaded: it loads with your next message')
    expect(chosenWords(model('a', { loadSeconds: 8 }), 'chat')).toBe('Not loaded: it loads with your next message, about 8 s')
  })

  it('names what each window asks for', () => {
    const asked: Record<PickedKind, string> = { chat: 'message', image: 'image', song: 'track', video: 'clip', vision: 'look', transcription: 'transcript' }
    for (const [kind, words] of Object.entries(asked)) expect(chosenWords(model('a'), kind as PickedKind)).toBe(`Not loaded: it loads with your next ${words}`)
  })
})

describe('ModelPicker', () => {
  const given = (models: Model[], chosen: Model | null, pending: string[] = []) => {
    studio.current = { status: { models } as unknown as Status, chosen: () => chosen, choose: () => {}, pending: new Set(pending) }
  }
  const draw = (kind: PickedKind = 'chat') => renderToStaticMarkup(createElement(ModelPicker, { kind }))
  const state = (html: string) => /<span class="studio-picker-state[^"]*" role="status">(.*?)<\/span>$/.exec(html.replace(/<\/div>$/, ''))?.[1]

  beforeEach(() => given([], null))

  it('shows the chosen model\'s light on the picker, and its state in words beside it', () => {
    const loaded = model('qwen', { loaded: true })
    given([model('big'), loaded], loaded)
    const html = draw()
    expect(html).toMatch(/<button[^>]*class="desk-popup-button"[^>]*><span class="desk-popup-icon" aria-hidden="true"><span[^>]*data-color="green"/)
    expect(state(html)).toBe('Loaded')
  })

  it('gives a model loading an amber light, and one only on disk none, with when it loads', () => {
    const loading = model('qwen', { loading: true, loadSeconds: 8 })
    given([loading], loading)
    const amber = draw()
    expect(amber).toMatch(/<span class="desk-popup-icon" aria-hidden="true"><span[^>]*data-color="amber"/)
    expect(state(amber)).toBe('Loading… (about 8 s)')

    const idle = model('qwen', { loadSeconds: 8 })
    given([idle], idle)
    const html = draw('chat')
    expect(html).not.toContain('desk-popup-icon')
    expect(state(html)).toBe('Not loaded: it loads with your next message, about 8 s')
  })

  it('counts a load asked for in the Models window as loading', () => {
    const asked = model('qwen')
    given([asked], asked, ['qwen'])
    const html = draw()
    expect(html).toContain('data-color="amber"')
    expect(state(html)).toBe('Loading…')
  })

  it('says nothing beside an empty picker', () => {
    expect(draw()).not.toContain('role="status"')
  })
})

describe('ModelPicker, with its kind held back (fornax-studio#359)', () => {
  it('chooses none, saying on the button that its models aren\'t available now, with no state beside it', () => {
    const ltx = model('video:ltx', { kind: 'video', name: 'LTX-2.5' })
    studio.current = { status: { models: [ltx] } as unknown as Status, chosen: () => ltx, choose: () => {}, pending: new Set() }
    const held = renderToStaticMarkup(createElement(ModelPicker, { kind: 'video', held: VIDEO_NEEDS_PRIVATE }))
    expect(held).toContain('data-held="true"')
    expect(held).toContain('>Not available now<')
    expect(held).not.toContain('role="status"')
    expect(held).not.toMatch(/<button[^>]*class="desk-popup-button"[^>]*disabled/)
    const free = renderToStaticMarkup(createElement(ModelPicker, { kind: 'video' }))
    expect(free).toContain('>LTX-2.5<')
    expect(free).not.toContain('Not available now')
    expect(free).toContain('role="status"')
  })
})

describe('pickerOptions (fornax-studio#359)', () => {
  const video = (id: string, more: Partial<Model> = {}) => model(id, { kind: 'video', ...more })

  it('lists every model of a kind held back, each unavailable, saying why', () => {
    const options = pickerOptions([video('ltx'), video('ltx-distilled', { loaded: false })], new Set(), VIDEO_NEEDS_PRIVATE)
    expect(options.map(o => o.value)).toEqual(['ltx', 'ltx-distilled'])
    for (const o of options) {
      expect(o.disabled).toBe(true)
      expect(o.description).toBe(VIDEO_NEEDS_PRIVATE)
    }
  })

  it('offers them, with their detail, where nothing holds the kind back', () => {
    const [o] = pickerOptions([video('ltx')], new Set())
    if (!o) throw new Error('no option')
    expect(o.disabled).toBe(false)
    expect(o.description).toBe(pickerDetail(video('ltx')))
  })

  it('still says a model is missing files before why the kind is held back', () => {
    const [o] = pickerOptions([video('ltx', { available: false })], new Set(), VIDEO_NEEDS_PRIVATE)
    if (!o) throw new Error('no option')
    expect(o.disabled).toBe(true)
    expect(o.description).toBe('Missing files: see Models')
  })
})

describe('the server-mode notice', () => {
  const server = 'http://127.0.0.1:54154'
  const notice = (unsupported: boolean, srv: string | null = server) =>
    renderToStaticMarkup(createElement(ServerModeNotice, { feature: 'image', mode: { unsupported, off: false, server: srv, shared: false, held: null, on: null } }))

  it('says Studio does not make the work on the server yet, and that its models can still be loaded there for other apps', () => {
    expect(serverModeWords('image', server)).toBe(`Studio doesn’t make images on ${server} yet. In Models, you can still load and pin its models there for the server’s other apps.`)
    expect(serverModeWords('song', server)).toContain('make songs on')
    expect(serverModeWords('video', server)).toContain('make videos on')
    expect(serverModeWords('transcription', server)).toContain('make transcripts on')
    expect(serverModeWords('image', null)).toContain('on a server yet')
  })

  it('on the shared server, says video runs on Studio’s own server for now, and to switch to Private (fornax-studio#359)', () => {
    expect(serverModeWords('video', server, true)).toBe(VIDEO_NEEDS_PRIVATE)
    expect(serverModeWords('image', server, true)).toContain('make images on')
    const html = renderToStaticMarkup(createElement(ServerModeNotice, { feature: 'video', mode: { unsupported: true, off: false, server, shared: true, held: VIDEO_NEEDS_PRIVATE, on: null } }))
    expect(html).toContain('Video runs on Studio’s own server for now. Switch to Private in Settings to make videos.')
  })

  it('is shown, as a note, only when the placement has the feature unsupported', () => {
    expect(notice(true)).toContain('role="note"')
    expect(notice(true)).toContain('Not supported in server mode yet.')
    expect(notice(false)).toBe('')
  })

  it('says video is off, and why, on a server with no ffmpeg (fornax4j#1206)', () => {
    const html = renderToStaticMarkup(createElement(ServerModeNotice, { feature: 'video', mode: { unsupported: false, off: true, server, shared: true, held: VIDEO_OFF, on: 'x' } }))
    expect(html).toContain('role="note"')
    expect(html).toContain('<strong>Video is off.</strong> This server can’t make videos: it has no ffmpeg. Install ffmpeg where the server runs, or switch to Private in Settings.')
    expect(html).not.toContain('Not supported in server mode yet.')
  })
})

describe('ranOnFigure (fornax-studio#143)', () => {
  it('names the server a run went to, and nothing for this computer or an older backend', () => {
    expect(ranOnFigure('http://127.0.0.1:54154')).toEqual([['On', 'http://127.0.0.1:54154']])
    expect(ranOnFigure('this computer')).toEqual([])
    expect(ranOnFigure(undefined)).toEqual([])
  })
})

