import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model, Status } from './api'
import { Memory, WidgetText, useMemoryWidget } from './Memory'
import { unloadable } from './pool'

const { studio } = vi.hoisted(() => ({ studio: { current: {} as Record<string, unknown> } }))
vi.mock('./state', () => ({ useStudio: () => studio.current }))

const model = (id: string, extra: Partial<Model> = {}) => ({ id, name: id, loaded: true, inUse: false, loading: false, stub: false, sizeBytes: 1024, ...extra }) as Model
const gpu = [{ card: 'card0', vramUsed: 1024, vramTotal: 2048, gttUsed: null, gttTotal: null }]
const status = (...models: Model[]) => ({ models, loadedBytes: 1024, budgetBytes: 4096, gpu }) as unknown as Status
const given = (extra: Record<string, unknown>) => {
  studio.current = { status: null, problem: null, unload: () => {}, pending: new Set(), failures: new Map(), ...extra }
}
const draw = () => renderToStaticMarkup(createElement(Memory))
const button = (html: string, label: string) => [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].map(m => m[0]).find(b => b.includes(`>${label}<`)) ?? ''

beforeEach(() => given({}))

describe('the Memory window', () => {
  it('shows what is loaded, and no stub nor model that only is loading', () => {
    given({ status: status(model('one'), model('two', { inUse: true }), model('coming', { loaded: false, loading: true }), model('pretend', { stub: true })) })
    const html = draw()
    for (const shown of ['one', 'two', 'Idle', 'Working', '1.00\u00a0KB of 4.00\u00a0KB', 'VRAM, card0']) expect(html).toContain(shown)
    expect(html).not.toMatch(/coming|pretend/)
    expect(button(html, 'Unload All')).not.toContain('disabled')
    // Unloading is destructive, filled in the danger colour (#262): a row's and Unload All
    expect(button(html, 'Unload All')).toContain('data-intent="destructive"')
    expect(button(html, 'Unload')).toContain('data-intent="destructive"')
  })
  it('says the backend is down', () => {
    given({ problem: 'HTTP 502' })
    expect(draw()).toContain('not answering: HTTP 502')
  })
  it('has nothing to unload when all is in use, loading or already being unloaded', () => {
    const models = [model('two', { inUse: true }), model('coming', { loaded: false, loading: true }), model('going')]
    expect(unloadable(status(...models), new Set(['going']))).toEqual([])
    given({ status: status(...models), pending: new Set(['going']) })
    expect(button(draw(), 'Unload All')).toContain('disabled')
    expect(unloadable(status(...models, model('one')), new Set(['going'])).map(m => m.id)).toEqual(['one'])
  })
  it('leaves a pinned model out of Unload All: it is unloaded from its own row, once asked (#97)', () => {
    expect(unloadable(status(model('kept', { pinned: true }), model('one')), new Set()).map(m => m.id)).toEqual(['one'])
    given({ status: status(model('kept', { pinned: true })), pending: new Set() })
    expect(button(draw(), 'Unload All')).toContain('disabled')
  })
})

describe('the Memory widget', () => {
  const text = (engine: string | null) => renderToStaticMarkup(createElement(WidgetText, { engine }))
  const widgetOf = (open: (() => void) | null, engine: string | null = 'Vulkan') => {
    let made: ReturnType<typeof useMemoryWidget> = null
    renderToStaticMarkup(createElement(() => ((made = useMemoryWidget(open, engine)), null)))
    return made as ReturnType<typeof useMemoryWidget>
  }
  it('says what is loaded, the GPU\'s memory and the engine', () => {
    given({ status: status(model('one')) })
    for (const said of ['1 loaded', 'GPU 1', 'Vulkan', 'data-state="loaded"']) expect(text('Vulkan')).toContain(said)
  })
  it('with a server, says what is loaded there, whoever loaded it, and clears when it is unloaded', () => {
    const onServer = (...models: Model[]) => ({ ...status(...models), server: 'https://fornax.example:8443', loadedBytes: 0 }) as unknown as Status
    given({ status: onServer(model('chat:q', { sizeBytes: 2048, residentBytes: 6144 }), model('other', { loaded: false })) })
    for (const said of ['1 loaded · 6.00\u00a0KB', 'On the server', 'title="Files on disk: 2.00\u00a0KB"', 'data-state="loaded"']) expect(text('Vulkan')).toContain(said)
    given({ status: onServer(model('chat:q', { sizeBytes: 2048, residentBytes: 0 })) })
    expect(text('Vulkan')).toContain('1 loaded · about 2.00\u00a0KB')
    expect(text('Vulkan')).not.toContain('title=')
    given({ status: status(model('one')) })
    expect(text('Vulkan')).not.toContain('title=')
    expect(text('Vulkan')).not.toContain('On the server')
    given({ status: onServer(model('chat:q', { loaded: false })) })
    expect(text('Vulkan')).toContain('Nothing loaded</span><span class="desk-text-caption desk-text-muted">On the server</span>')
    expect(text('Vulkan')).toContain('data-state="idle"')
  })
  it('says that the backend is down, and nothing it knew before', () => {
    given({ status: status(model('one')), problem: 'HTTP 502' })
    expect(text('Vulkan')).toContain('Fornax backend not answering')
    expect(text('Vulkan')).not.toMatch(/loaded|GPU memory|Vulkan/)
  })
  it('is not there before the backend first answers, or fails to', () => {
    expect(widgetOf(() => {})).toBeNull()
  })
  it('is Status, opens Memory when chosen, shows the lines, and says nothing aloud while the backend answers', () => {
    given({ status: status(model('one')) })
    const open = vi.fn()
    const memory = widgetOf(open)!
    expect(memory).toMatchObject({ id: 'status', label: 'Status', onSelect: open })
    expect(memory.announce).toBeUndefined()
    const html = renderToStaticMarkup(createElement(() => memory.content))
    expect(html).toContain('studio-widget-lines')
    expect(html).toContain('1 loaded')
  })
  it('opens nothing when given nothing to open, as hosted, where there is no Memory window', () => {
    given({ status: status(model('one')) })
    expect(widgetOf(null)).not.toHaveProperty('onSelect')
  })
  it('says aloud that the backend stopped answering', () => {
    given({ problem: 'HTTP 502' })
    expect(widgetOf(() => {})!.announce).toBe('Fornax backend not answering')
  })
})
