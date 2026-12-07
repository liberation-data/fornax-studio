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

describe('with a server, the server\'s models', () => {
  const SERVER = 'https://fornax.example:8443'
  const onServer = (...models: Model[]) => ({ ...status(...models), cacheRoot: null, server: SERVER }) as unknown as Status
  const served = (id: string, name: string, extra: Partial<Model> = {}) => model(id, name, { parts: [], sizeBytes: -1, ...extra })

  it('lists them where the cache was, saying where they are, and not this computer\'s cache', () => {
    given(onServer(served('chat:qwen3-0.6b', 'Qwen3 0.6B'), served('chat:acme/x-GGUF:Q4_K_M', 'acme/x-GGUF:Q4_K_M', { loaded: true })))
    const html = draw('')
    expect(html).toContain(`>On ${SERVER}<`)
    expect(html).not.toContain('In the cache')
    const shown = rows(html, `Models on ${SERVER}`)
    expect(shown).toHaveLength(2)
    expect(shown[0]).toContain(`On ${SERVER}`)
    expect(shown[0]).toContain('Not loaded')
    expect(shown[0]).toContain('—')
    expect(shown[1]).toContain('Loaded')
    expect(html).toContain(`Models on ${SERVER}</p>`)
    expect(html).not.toContain('Hugging Face cache')
    // loaded and unloaded on the server, not from here
    expect(html).not.toMatch(/<button[^>]*>(Load|Unload)<\/button>/)
  })

  it('isn\'t this computer\'s cache when the server set can\'t be used, though it has no address to show', () => {
    given({ ...onServer(), server: null, problem: 'the server set in Settings is not a URL' } as unknown as Status)
    const html = draw('')
    expect(html).toContain('>On the server<')
    expect(html).not.toContain('In the cache')
    expect(html).toContain('The server serves no model Studio runs yet.')
    expect(html).toContain('Studio couldn&#x27;t list the server&#x27;s models: the server set in Settings is not a URL')
  })

  it('says a download under way, with its progress, and one that failed, in the server\'s words', () => {
    given(onServer(
      served('chat:acme/down-GGUF:Q4_K_M', 'down', { available: false, download: { state: 'downloading', progress: { fraction: 0.25, phase: 'DOWNLOADING', setBytesDone: 250, setBytesTotal: 1000, bytesPerSecond: 0, etaSeconds: null } as never } }),
      served('chat:acme/fail-GGUF:Q4_K_M', 'fail', { available: false, download: { state: 'failed', code: 'hub_access_denied', message: 'the server\'s token can\'t read it' } }),
    ))
    const [down, fail] = rows(draw(''), `Models on ${SERVER}`)
    expect(down).toContain('Downloading 25%')
    expect(down).toContain('250 B of 1000 B')
    expect(fail).toContain('Download failed')
    expect(fail).toContain(`Its download on ${SERVER} failed: the server&#x27;s token can&#x27;t read it`)
  })

  it('says why it listed nothing when the server couldn\'t be asked', () => {
    given({ ...onServer(), problem: `can't reach the server (${SERVER})` } as Status)
    const html = draw('')
    expect(html).toContain(`Studio couldn&#x27;t list the server&#x27;s models: can&#x27;t reach the server (${SERVER})`)
    expect(html).toContain(`${SERVER} serves no model Studio runs yet.`)
  })
})
