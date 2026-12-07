import { Button } from '@liberation-data/desk/react'
import { createElement, isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model, Status } from './api'
import { ModelLists, Models, NoMatches } from './Models'
import type { ModelsProps } from './Models'
import { HOST_MANAGES, localDownloads, serverDownloads } from './modelDownloads'

const { studio } = vi.hoisted(() => ({ studio: { current: {} as Record<string, unknown> } }))
vi.mock('./state', () => ({ useStudio: () => studio.current }))
/** The props the search field was last drawn with, to type into it and press keys. */
const { field } = vi.hoisted(() => ({ field: { current: {} as { onChange?: (e: unknown) => void; onKeyDown?: (e: unknown) => void; ref?: { current: unknown } } } }))
vi.mock('@liberation-data/desk/react', async original => {
  const desk = await original<typeof import('@liberation-data/desk/react')>()
  return { ...desk, TextField: (props: Parameters<typeof desk.TextField>[0]) => {
    field.current = props as typeof field.current
    return createElement(desk.TextField, props)
  } }
})

const model = (id: string, name: string, extra: Partial<Model> = {}) => ({
  id, name, kind: 'chat', engine: 'llama.cpp', available: true, sizeBytes: 1024, parts: [{ role: 'model', repo: `org/${id}`, file: 'f.gguf', present: true }],
  loaded: false, inUse: false, loading: false, stub: false, license: null, loadSeconds: null, ...extra,
}) as Model
const status = (...models: Model[]) => ({ cacheRoot: '/cache', models, stubs: [] }) as unknown as Status
const given = (s: Status | null) => {
  studio.current = { status: s, problem: null, refresh: () => {}, load: () => {}, unload: () => {}, pending: new Set() }
}
const draw = (query: string) => renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {} }))
/** The rows of the table with this label. */
const rows = (html: string, label: string) => {
  const table = html.split(`aria-label="${label}"`)[1]?.split('</table>')[0] ?? ''
  return [...table.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => m[1] ?? '').filter(r => !r.includes('<th'))
}

beforeEach(() => given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }))))

describe('the Models window\'s search', () => {
  it('is one labelled field, empty when the window opens, with a live region for its count', () => {
    const html = renderToStaticMarkup(createElement(Models))
    expect(html).toMatch(/<label[^>]*>Search models<\/label>/)
    expect(html).toMatch(/<input[^>]*type="search"[^>]*value=""/)
    expect(html).toMatch(/<p class="studio-sr" role="status"><\/p>/)
    expect(rows(html, 'Models in the cache')).toHaveLength(2)
  })

  it('lists only the cached models that match, and says how many', () => {
    const html = draw('image')
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('FLUX.2 klein')
    // the catalogue isn't read yet in a static render, so it counts as none
    expect(html).toContain('role="status">1 model matches &#x27;image&#x27;: 0 to get, 1 in the cache.</p>')
  })

  it('says so in the list when none of the cache matches', () => {
    const html = draw('whisper')
    expect(rows(html, 'Models in the cache')).toHaveLength(0)
    expect(html).toContain('None of these match the search.')
  })

  it('tells the window what is typed, and clears it on Esc', () => {
    const onQuery = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: 'qwen', onQuery }))
    field.current.onChange?.({ target: { value: 'qwen chat' } })
    expect(onQuery).toHaveBeenLastCalledWith('qwen chat')
    field.current.onKeyDown?.({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} })
    expect(onQuery).toHaveBeenLastCalledWith('')
  })

  it('gives focus back to the field when it clears, as the Clear button that had it goes', () => {
    const onQuery = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: 'flux', onQuery }))
    const focus = vi.fn()
    if (field.current.ref) field.current.ref.current = { focus }
    // Esc and the Clear button share one way to clear; the button's notice isn't drawn in a static render.
    field.current.onKeyDown?.({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} })
    expect(onQuery).toHaveBeenLastCalledWith('')
    expect(focus).toHaveBeenCalledOnce()
  })

  it('keeps the list\'s own words for an empty cache', () => {
    given(status())
    expect(draw('qwen')).toContain('Nothing in the cache that Fornax can run yet.')
  })
})

describe('NoMatches', () => {
  /** The Button among an element's children. */
  const button = (node: ReactNode): ReactElement<{ onClick: () => void; children: ReactNode }> | undefined => {
    if (!isValidElement<{ children?: ReactNode }>(node)) return undefined
    if (node.type === Button) return node as ReactElement<{ onClick: () => void; children: ReactNode }>
    return [node.props.children].flat().map(button).find(Boolean)
  }

  it('says nothing matches, and its button clears the search', () => {
    const onClear = vi.fn()
    const notice = NoMatches({ query: 'flux', onClear })
    expect(renderToStaticMarkup(notice)).toContain('No models match &#x27;flux&#x27;.')
    const clear = button(notice)
    expect(clear?.props.children).toBe('Clear the search')
    clear?.props.onClick()
    expect(onClear).toHaveBeenCalledOnce()
  })
})

describe('Load and Unload', () => {
  beforeEach(() => given(status(model('here', 'here'), model('there', 'there', { loaded: true }))))
  const drawn = (props: ModelsProps) => renderToStaticMarkup(createElement(Models, props))
  const buttons = (html: string) =>
    [...html.matchAll(/(<span title="([^"]*)">)?(<button[^>]*>)(Load|Unload)</g)].map(m => `${m[4]}${/\bdisabled\b/.test(m[3] ?? '') ? ' disabled' : ''}${m[2] ? ` (${m[2]})` : ''}`)

  it('loads and unloads each model, unless one says why it can’t', () => {
    expect(buttons(drawn({ readOnly: false }))).toEqual(['Load', 'Unload'])
    const managed = buttons(drawn({ readOnly: false, rowDisabled: m => (m.id === 'there' ? 'Managed by the server' : null) }))
    expect(managed).toEqual(['Load', 'Unload disabled (Managed by the server)'])
  })

  it('has no Load or Unload, and nothing to get, read-only', () => {
    const html = drawn({ readOnly: true })
    expect(buttons(html)).toEqual([])
    expect(html).not.toContain('Get models')
  })

  it('counts no models to get, read-only, so a search that matches nothing says so', () => {
    given(status())
    const html = renderToStaticMarkup(createElement(ModelLists, { query: 'whisper', onQuery: () => {}, readOnly: true }))
    expect(html).toContain('No models match')
    expect(html).toContain('Nothing in the cache that Fornax can run yet.')
    expect(html).not.toContain('Get one above')
  })
})

describe('Get models, where models run', () => {
  const drawn = (getModels: Parameters<typeof ModelLists>[0]['getModels'], readOnly = false) =>
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, readOnly, getModels }))

  it('is the list to get, wherever the files go', () => {
    expect(drawn({ on: localDownloads })).toContain('Get models')
    expect(drawn({ on: serverDownloads('https://fornax.example') }, true)).toContain('Get models')
  })

  it('is a line saying who manages the models when it is off, and counts nothing to get', () => {
    const html = drawn({ off: HOST_MANAGES }, true)
    expect(html).not.toContain('Get models')
    expect(html).toContain(`<p class="studio-get-off desk-text-small desk-text-muted">${HOST_MANAGES}</p>`)
  })

  it('points an empty cache at Get models only where it is drawn', () => {
    given(status())
    expect(drawn({ on: serverDownloads('https://fornax.example') }, true)).toContain('Get one above')
    expect(drawn({ off: 'https://fornax.example manages its own models' })).not.toContain('Get one above')
  })

  it('is nothing while it isn\'t known', () => {
    expect(drawn(null, true)).not.toContain('Get models')
    expect(drawn(null, true)).not.toContain('studio-get-off')
  })
})
