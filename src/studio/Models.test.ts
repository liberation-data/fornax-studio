import { Button } from '@liberation-data/desk/react'
import { createElement, isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADDED_KEY } from './addedModels'
import type { AddedModel } from './addedModels'
import type { Model, Placement, Status } from './api'
import { GetModels, addedSearchable, offeredSearchable } from './GetModels'
import { FIND_MODELS, ModelLists, Models, NoMatches, detailWithContext, largerContextStep, referenceIn, sized, stillSizing } from './Models'
import { HOST_SERVER_OFF, modelActions } from './modelActions'
import type { ModelActions } from './modelActions'
import { localDownloads, serverDownloads } from './modelDownloads'
import { UNKNOWN_KIND, segmentsShown } from './modelKinds'
import { matching } from './modelSearch'

const { studio } = vi.hoisted(() => ({ studio: { current: {} as Record<string, unknown> } }))
vi.mock('./state', () => ({ useStudio: () => studio.current }))
/** The backend's placement as the window reads it: undefined (not yet read), as a static render has it, unless a test says. */
const { placed, following } = vi.hoisted(() => ({ placed: { current: undefined as Placement | null | undefined }, following: { current: undefined as unknown } }))
vi.mock('./usePlacement', async original => ({ ...(await original<typeof import('./usePlacement')>()), usePlacement: (f?: unknown) => {
  following.current = f
  return placed.current
} }))
/** The props the search field was last drawn with, to type into it and press keys. */
const { field } = vi.hoisted(() => ({ field: { current: {} as { onChange?: (e: unknown) => void; onKeyDown?: (e: unknown) => void; ref?: { current: unknown } } } }))
/** The columns the models' table was last drawn with, to draw a row's cells and press its buttons. */
const { table } = vi.hoisted(() => ({ table: { columns: [] as { key: string; render?: (row: never) => unknown }[] } }))
/** The commands the window last answered, by id. */
const { commands } = vi.hoisted(() => ({ commands: new Map<string, () => void>() }))
/** The props the kinds' segmented control and Get models were last drawn with. */
const { kinds, getModels } = vi.hoisted(() => ({
  kinds: { current: null as { options: { value: string; label: string }[]; value: string; label: string; onChange: (v: string) => void } | null },
  getModels: { current: null as { query?: string; segment?: string; onAdded?: (kind: string | null) => void
    failedOnServer?: (ref: string, kind: string | null) => unknown; onServer?: (ref: string, kind: string | null) => boolean } | null },
}))
/** The props "Add any model…"'s sheet was last drawn with (a Sheet draws nothing outside a browser). */
const { addSheet } = vi.hoisted(() => ({ addSheet: { current: null as { initial?: string } | null } }))
vi.mock('./AddModel', async original => {
  const real = await original<typeof import('./AddModel')>()
  return { ...real, AddModel: (props: Parameters<typeof real.AddModel>[0]) => {
    addSheet.current = props
    return createElement(real.AddModel, props)
  } }
})
vi.mock('./GetModels', async original => {
  const real = await original<typeof import('./GetModels')>()
  return { ...real, GetModels: (props: Parameters<typeof real.GetModels>[0]) => {
    getModels.current = props
    return createElement(real.GetModels, props)
  } }
})
vi.mock('@liberation-data/desk/react', async original => {
  const desk = await original<typeof import('@liberation-data/desk/react')>()
  return { ...desk, useCommand: (id: string, handler: () => void) => {
    commands.set(id, handler)
  }, SegmentedControl: (props: Parameters<typeof desk.SegmentedControl>[0]) => {
    kinds.current = props as unknown as typeof kinds.current
    return createElement(desk.SegmentedControl, props)
  }, TextField: (props: Parameters<typeof desk.TextField>[0]) => {
    field.current = props as typeof field.current
    return createElement(desk.TextField, props)
  }, Table: (props: Parameters<typeof desk.Table>[0]) => {
    table.columns = props.columns as unknown as typeof table.columns
    return createElement(desk.Table, props)
  } }
})

const model = (id: string, name: string, extra: Partial<Model> = {}) => ({
  id, name, kind: 'chat', engine: 'llama.cpp', available: true, sizeBytes: 1024, parts: [{ role: 'model', repo: `org/${id}`, file: 'f.gguf', present: true }],
  loaded: false, inUse: false, loading: false, stub: false, license: null, loadSeconds: null, ...extra,
}) as Model
const status = (...models: Model[]) => ({ cacheRoot: '/cache', models, stubs: [] }) as unknown as Status
const given = (s: Status | null, failures: ReadonlyMap<string, string> = new Map()) => {
  studio.current = { status: s, problem: null, refresh: () => {}, load: () => {}, unload: () => {}, pin: () => {}, pending: new Set(), failures }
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

describe('the Models window\'s kinds', () => {
  const drawIn = (query: string, segment?: string, extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, segment, ...extra } as Parameters<typeof ModelLists>[0]))
  const labels = () => kinds.current?.options.map(o => o.label)
  beforeEach(() => {
    kinds.current = null
    given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }),
      model('whisper', 'Whisper small', { kind: 'transcription', engine: 'whisper.cpp' })))
  })

  it('is a labelled segmented control: All, picked at first, then each kind there is a model of', () => {
    const html = renderToStaticMarkup(createElement(Models))
    expect(html).toContain('role="radiogroup" aria-label="Models by kind"')
    expect(labels()).toEqual(['All', 'Chat', 'Image', 'Audio'])
    expect(kinds.current?.value).toBe('all')
    expect(rows(html, 'Models in the cache')).toHaveLength(3)
  })

  it('isn\'t drawn with no models to sort', () => {
    given(status())
    drawIn('')
    expect(kinds.current).toBeNull()
  })

  it('narrows the list to the segment chosen, and tells the window which is chosen', () => {
    const onSegment = vi.fn()
    const html = drawIn('', 'audio', { onSegment })
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('Whisper small')
    expect(kinds.current?.value).toBe('audio')
    kinds.current?.onChange('image')
    expect(onSegment).toHaveBeenLastCalledWith('image')
  })

  it('narrows Get models to the same segment and search', () => {
    drawIn('flux', 'image')
    expect(getModels.current).toMatchObject({ query: 'flux', segment: 'image' })
  })

  it('searches every kind while something is typed, each segment counting its matches', () => {
    const html = drawIn('s')
    expect(labels()).toEqual(['All (2)', 'Chat (0)', 'Image (1)', 'Audio (1)'])
    expect(rows(html, 'Models in the cache')).toHaveLength(2)
  })

  it('keeps a search to the segment chosen, and counts across every kind as it does', () => {
    const html = drawIn('s', 'image')
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('FLUX.2 klein')
    // what is said is of every kind's matches, as the counts are, not of the segment's alone
    expect(html).toContain('role="status">2 models match &#x27;s&#x27;: 0 to get, 2 in the cache.</p>')
  })

  it('goes to All as a search starts, and keeps the segment as it goes on', () => {
    const onSegment = vi.fn()
    drawIn('', 'image', { onSegment })
    field.current.onChange?.({ target: { value: 'f' } })
    expect(onSegment).toHaveBeenLastCalledWith('all')
    drawIn('f', 'image', { onSegment })
    field.current.onChange?.({ target: { value: 'fl' } })
    expect(onSegment).toHaveBeenLastCalledWith('image')
  })

  it('goes to All when "Add any model…" adds one the segment would hide, and stays under All or Chat', () => {
    const onSegment = vi.fn()
    drawIn('', 'image', { onSegment })
    getModels.current?.onAdded?.(null)
    expect(onSegment).toHaveBeenLastCalledWith('all')
    onSegment.mockClear()
    for (const kept of ['all', 'chat']) {
      drawIn('', kept, { onSegment })
      getModels.current?.onAdded?.(null)
    }
    expect(onSegment).not.toHaveBeenCalled()
  })

  it('answers Ctrl+F (⌘F) by focusing the search and selecting what is in it', () => {
    drawIn('qwen')
    const focus = vi.fn()
    const select = vi.fn()
    if (field.current.ref) field.current.ref.current = { focus, select }
    commands.get(FIND_MODELS)?.()
    expect(focus).toHaveBeenCalled()
    expect(select).toHaveBeenCalled()
  })

  it('narrows the list to the models that call tools under Tools, of whichever kind', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] }), model('gemma', 'Gemma 3', { kind: 'vision', capabilities: ['chat', 'vision', 'tools'] }),
      model('plain', 'Plain chat', { capabilities: ['chat'] })))
    const shown = rows(drawIn('', 'tools'), 'Models in the cache')
    expect(labels()).toEqual(['All', 'Chat', 'Tools', 'Vision'])
    expect(kinds.current?.value).toBe('tools')
    expect(shown.map(r => r.includes('Qwen3 0.6B') || r.includes('Gemma 3'))).toEqual([true, true])
  })

  it('falls back to All when the segment chosen has no models left', () => {
    const html = drawIn('', 'video')
    expect(kinds.current?.value).toBe('all')
    expect(rows(html, 'Models in the cache')).toHaveLength(3)
  })
})

describe('the Models window\'s models added by you', () => {
  const added = (ref: string): AddedModel => ({
    ref, license: 'apache-2.0', licenseLink: null, cardUrl: `https://huggingface.co/${ref.split(':')[0]}`, files: ['tiny-Q4_K_M.gguf'],
    server: null, added: '2026-12-07T10:00:00.000Z', kind: null,
  })
  const mine = [added('acme/tiny-GGUF:Q4_K_M'), added('acme/other-GGUF:Q8_0')]
  const drawIn = (query: string, segment: string) =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, segment } as Parameters<typeof ModelLists>[0]))
  beforeEach(() => {
    const store = new Map([[ADDED_KEY, JSON.stringify(mine)]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    // a cached image and video model, so their segments are on the row
    given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }),
      model('ltx', 'LTX', { kind: 'video', engine: 'ltx' })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('are listed under All and Chat, their kind being unknown', () => {
    expect(rows(drawIn('', 'all'), 'Models added by you')).toHaveLength(2)
    expect(rows(drawIn('', 'chat'), 'Models added by you')).toHaveLength(2)
  })

  it('aren\'t listed under any other kind', () => {
    for (const segment of ['image', 'video']) expect(drawIn('', segment)).not.toContain('Models added by you')
  })

  it('are listed under the kind the lookup said: an embedding GGUF under Embedding, not Chat (fornax-studio#139)', () => {
    const store = new Map([[ADDED_KEY, JSON.stringify([added('acme/tiny-GGUF:Q4_K_M'), { ...added('acme/embed-GGUF:Q8_0'), kind: 'embedding' }])]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    given(status(model('qwen', 'Qwen3 0.6B'), model('bge', 'BGE M3', { kind: 'embedding' })))
    const chat = rows(drawIn('', 'chat'), 'Models added by you')
    expect(chat).toHaveLength(1)
    expect(chat[0]).toContain('acme/tiny-GGUF:Q4_K_M')
    const embedding = rows(drawIn('', 'embedding'), 'Models added by you')
    expect(embedding).toHaveLength(1)
    expect(embedding[0]).toContain('acme/embed-GGUF:Q8_0')
    expect(rows(drawIn('', 'all'), 'Models added by you')).toHaveLength(2)
  })

  it('stay in the segment chosen when one added is of its kind, and go to All when not', () => {
    given(status(model('qwen', 'Qwen3 0.6B'), model('bge', 'BGE M3', { kind: 'embedding' })))
    const onSegment = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, segment: 'embedding', onSegment }))
    getModels.current?.onAdded?.('embedding')
    expect(onSegment).not.toHaveBeenCalled()
    getModels.current?.onAdded?.('chat')
    expect(onSegment).toHaveBeenLastCalledWith('all')
    onSegment.mockClear()
    getModels.current?.onAdded?.(null)
    expect(onSegment, 'a kind the lookup couldn\'t tell is listed under Chat, not Embedding').toHaveBeenLastCalledWith('all')
  })

  it('aren\'t listed under Tools, Studio being told nothing of what they do', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] })))
    const html = drawIn('', 'tools')
    expect(kinds.current?.value).toBe('tools')
    expect(html).not.toContain('Models added by you')
  })

  it('go to All when added under Tools', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] })))
    const onSegment = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, segment: 'tools', onSegment }))
    getModels.current?.onAdded?.(null)
    expect(onSegment).toHaveBeenLastCalledWith('all')
  })

  it('are narrowed by the search, as the other lists are', () => {
    const shown = rows(drawIn('tiny', 'all'), 'Models added by you')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('acme/tiny-GGUF:Q4_K_M')
  })

  it('are counted while searching in All and Chat alone, and bring Chat onto the row', () => {
    // what Get models tells the window it offers: the catalogue's sets (none here) and these
    const offered = mine.map(addedSearchable)
    const shown = segmentsShown([{ kind: 'image' }, { kind: 'video' }, ...offered], matching(offered, 'tiny', o => o))
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 1], ['chat', 1], ['image', 0], ['video', 0]])
    expect(offered.every(o => o.kind === UNKNOWN_KIND)).toBe(true)
  })

  it('are offered, matched and counted while searching by the kind the lookup said (fornax-studio#139)', () => {
    const embed = { ...mine[0]!, ref: 'acme/embed-GGUF:Q8_0', kind: 'embedding' }
    const offered = offeredSearchable([], [embed, ...mine], () => false)
    expect(offered[0]?.kind).toBe('embedding')
    const shown = segmentsShown([{ kind: 'image' }, ...offered], matching(offered, 'acme', o => o))
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 3], ['chat', 2], ['image', 0], ['embedding', 1]])
    expect(matching(offered, 'embedding', o => o).map(o => o.name)).toEqual(['acme/embed-GGUF:Q8_0'])
  })

  it('aren\'t matched by their unknown kind, Studio\'s word and not theirs, but are by their repo', () => {
    expect(matching(mine, 'unknown', addedSearchable)).toEqual([])
    expect(drawIn('unknown', 'all')).not.toContain('Models added by you')
    expect(matching(mine, 'acme/other-GGUF', addedSearchable)).toEqual([mine[1]])
  })

  it('leave a catalogue set\'s capabilities on what Get models offers, so a set that calls tools brings Tools onto the row', () => {
    const set = { id: 'qwen3', title: 'Qwen3', kind: 'chat', engine: 'llama.cpp', parts: [], license: null, capabilities: ['chat', 'tools'] }
    const offered = offeredSearchable([set as unknown as Parameters<typeof offeredSearchable>[0][number]], mine, () => false)
    expect(segmentsShown(offered, null).map(s => s.value)).toEqual(['all', 'chat', 'tools'])
    expect(segmentsShown(offered, matching(offered, 'qwen', o => o)).map(s => [s.value, s.count])).toEqual([['all', 1], ['chat', 1], ['tools', 1]])
  })

  it('are offered to get until downloaded, then left to the cache to count', () => {
    const downloaded = (m: AddedModel) => m.ref === 'acme/tiny-GGUF:Q4_K_M'
    expect(offeredSearchable([], mine, downloaded).map(o => o.name)).toEqual(['acme/other-GGUF:Q8_0'])
    expect(offeredSearchable([], mine, () => false)).toHaveLength(2)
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
    expect(renderToStaticMarkup(notice)).not.toContain('Add any model…')
  })

  it('offers to add the model by its Hugging Face name, given a way to', () => {
    const onAdd = vi.fn()
    const notice = NoMatches({ query: 'acme/tiny-GGUF', onClear: () => {}, onAdd })
    expect(renderToStaticMarkup(notice)).toContain('Not in the catalogue? Add it by its Hugging Face name.')
    const buttons = (node: ReactNode): ReactElement<{ onClick: () => void; children: ReactNode }>[] => {
      if (!isValidElement<{ children?: ReactNode }>(node)) return []
      if (node.type === Button) return [node as ReactElement<{ onClick: () => void; children: ReactNode }>]
      return [node.props.children].flat().flatMap(buttons)
    }
    const add = buttons(notice).find(b => b.props.children === 'Add any model…')
    add?.props.onClick()
    expect(onAdd).toHaveBeenCalledOnce()
  })
})

describe('Add any model…', () => {
  const lists = (getModels: Parameters<typeof ModelLists>[0]['getModels'], query = '') =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, getModels }))
  /** The search row's markup: the field and what sits beside it. */
  const searchRow = (html: string) => html.split('class="studio-models-search"')[1]?.split('</div></div>')[0] ?? ''

  it('sits beside the search where models can be got, here or on a server, and not where they can\'t', () => {
    expect(searchRow(lists({ on: localDownloads }))).toContain('Add any model…')
    expect(searchRow(lists({ on: serverDownloads('https://fornax.example:8443') }))).toContain('Add any model…')
    expect(lists({ off: 'Get models is off.' })).not.toContain('Add any model…')
    expect(lists(null)).not.toContain('Add any model…')
  })

  it('is the search row\'s last control, right after the field, and no section title carries it (fornax-studio#162)', () => {
    const html = lists({ on: localDownloads })
    const row = searchRow(html)
    expect(row.indexOf('<input')).toBeGreaterThanOrEqual(0)
    expect(row.indexOf('Add any model…'), 'after the field it acts with').toBeGreaterThan(row.indexOf('<input'))
    expect(html, 'not at the far end of a section\'s title').not.toContain('desk-section-actions')
  })

  it('opens the sheet with the search when the search is a reference or model page, so it is looked up at once', () => {
    expect(referenceIn('  acme/tiny-GGUF:Q4_K_M ')).toBe('acme/tiny-GGUF:Q4_K_M')
    expect(referenceIn('https://huggingface.co/acme/tiny-GGUF')).toBe('https://huggingface.co/acme/tiny-GGUF')
    expect(referenceIn('tiny model'), 'words, not a reference: the sheet opens empty').toBe('')
    expect(referenceIn('')).toBe('')
  })

  it('doesn\'t reopen a sheet from an ask made before Get models was drawn again (turned off, then on)', () => {
    /** What the sheet was drawn to look up by this first draw, or null if it wasn't drawn. */
    const asked = (addAsk: { text: string; n: number } | null): string | null => {
      addSheet.current = null
      renderToStaticMarkup(createElement(GetModels, { onGot: () => {}, downloads: localDownloads, addAsk }))
      return (addSheet.current as { initial?: string } | null)?.initial ?? null
    }
    expect(asked(null)).toBeNull()
    expect(asked({ text: 'acme/tiny-GGUF:Q4_K_M', n: 1 }), 'an earlier ask, already answered or closed').toBeNull()
  })
})

describe('Load, Unload and Pin', () => {
  const SERVER = 'https://fornax.example:8443'
  const HERE: ModelActions = { load: true, pin: false, note: null }
  const THERE: ModelActions = { load: true, pin: true, note: null }
  beforeEach(() => given(status(model('here', 'here'), model('there', 'there', { loaded: true }))))
  afterEach(() => { placed.current = undefined })
  const drawn = (actions?: ModelActions, hosted = false) =>
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, actions, getModels: null }))

  it('says under a server\'s models how long an unpinned one stays loaded, where the server says (fornax-studio#140)', () => {
    const onServer = (idleMinutes?: number | null): Placement => ({ placement: 'server', server: SERVER, provided: true, valid: true,
      problem: null, local: 'off', features: { load: 'server' }, ...(idleMinutes === undefined ? {} : { idleMinutes }) })
    placed.current = onServer(15)
    expect(drawn(THERE)).toContain('<p class="desk-text-caption desk-text-muted">Unpinned, a model unloads after 15 idle minutes; pin one to keep it loaded.</p>')
    placed.current = onServer(null)
    expect(drawn(THERE), 'a server that never unloads one').not.toContain('unloads after')
    placed.current = onServer()
    expect(drawn(THERE), 'a server that doesn\'t say').not.toContain('unloads after')
    placed.current = onServer(15)
    expect(drawn(HERE), 'nowhere to pin').not.toContain('unloads after')
  })
  /** Each row's buttons, in order: its words, "disabled", and the title that says why. */
  const buttons = (html: string) =>
    [...html.matchAll(/(<span title="([^"]*)">)?(<button[^>]*>)(Load|Unload|Pin|Unpin)</g)].map(m => `${m[4]}${/\bdisabled\b/.test(m[3] ?? '') ? ' disabled' : ''}${m[2] ? ` (${m[2]})` : ''}`)

  it('loads and unloads each of this computer\'s models, with nothing to pin', () => {
    expect(buttons(drawn(HERE))).toEqual(['Load', 'Unload'])
  })

  it('loads, unloads, pins and unpins a server\'s models, hosted as not', () => {
    given({ ...status(model('a', 'a', { parts: [] }), model('b', 'b', { loaded: true }), model('c', 'c', { loaded: true, pinned: true })), cacheRoot: null, server: SERVER } as unknown as Status)
    for (const hosted of [false, true]) {
      const html = drawn(THERE, hosted)
      expect(buttons(html)).toEqual(['Load', 'Pin', 'Unload', 'Pin', 'Unload', 'Unpin'])
      expect(rows(html, `Models on ${SERVER}`)[2]).toContain('<span class="studio-badge">pinned</span>')
    }
  })

  it('lists a server\'s embedding model as one, and loads, unloads, pins and unpins it there by its id', () => {
    const embedder = model('embedding:qwen3-embedding-0.6b', 'qwen3-embedding-0.6b', { kind: 'embedding', parts: [], defaults: {} })
    const load = vi.fn(), unload = vi.fn(), pin = vi.fn()
    const press = (m: Model) => {
      studio.current = { ...studio.current, load, unload, pin }
      renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted: true, actions: THERE, getModels: null }))
      const cell = table.columns.find(c => c.key === 'action')?.render?.(m as never)
      // each Button in the cell, by its words
      const found: ReactElement<{ onClick: () => void; children: ReactNode }>[] = []
      const walk = (node: unknown) => {
        if (!isValidElement<{ children?: ReactNode }>(node)) return
        if (node.type === Button) found.push(node as ReactElement<{ onClick: () => void; children: ReactNode }>)
        ;[node.props.children].flat().forEach(walk)
      }
      walk(cell)
      for (const b of found) b.props.onClick()
      return found.map(b => b.props.children)
    }
    given({ ...status(embedder), cacheRoot: null, server: SERVER } as unknown as Status)
    const html = drawn(THERE, true)
    const [row] = rows(html, `Models on ${SERVER}`)
    expect(row).toContain('qwen3-embedding-0.6b')
    expect(row).toContain('Embedding')
    expect(buttons(html)).toEqual(['Load', 'Pin'])

    expect(press(embedder)).toEqual(['Load', 'Pin'])
    expect(load).toHaveBeenCalledWith('embedding:qwen3-embedding-0.6b')
    expect(pin).toHaveBeenCalledWith('embedding:qwen3-embedding-0.6b', true)
    expect(press({ ...embedder, loaded: true, pinned: true })).toEqual(['Unload', 'Unpin'])
    expect(unload).toHaveBeenCalledWith('embedding:qwen3-embedding-0.6b')
    expect(pin).toHaveBeenCalledWith('embedding:qwen3-embedding-0.6b', false)
  })

  it('finds a server\'s embedding model by its kind', () => {
    given({ ...status(model('chat:a', 'a'), model('embedding:e', 'e', { kind: 'embedding' })), cacheRoot: null, server: SERVER } as unknown as Status)
    const shown = rows(renderToStaticMarkup(createElement(ModelLists, { query: 'embedding', onQuery: () => {}, actions: THERE, getModels: null })), `Models on ${SERVER}`)
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('Embedding')
  })

  it('holds back Load and Pin, saying why, for a model still downloading or whose download failed; never Unload or Unpin', () => {
    given({ ...status(
      model('down', 'down', { available: false, download: { state: 'downloading', progress: null } }),
      model('fail', 'fail', { available: false, download: { state: 'failed', code: 'x', message: null }, pinned: true }),
    ), cacheRoot: null, server: SERVER } as unknown as Status)
    const still = `Still downloading to ${SERVER}: load it once it is there`
    const html = drawn(THERE)
    expect(buttons(html)).toEqual([`Load disabled (${still})`, `Pin disabled (${still})`,
      'Load disabled (Its download failed: get it again to load it)', 'Unpin'])
    // said to a screen reader too: a disabled button takes no focus, and its title isn't read out
    expect(html).toContain(`<span class="studio-sr">${still}</span>`)
  })

  it('holds back Load for one of this computer\'s models missing files', () => {
    given(status(model('gone', 'gone', { available: false })))
    expect(buttons(drawn(HERE))).toEqual(['Load disabled (Some of its files aren’t here)'])
  })

  it('says a failed load on its row, in the backend\'s words', () => {
    const refused = `the server (${SERVER}): qwen3-4b doesn't fit: it needs 9\u00a0GB, 3\u00a0GB is free`
    given(status(model('here', 'here')), new Map([['here', refused]]))
    const [row] = rows(drawn(THERE), 'Models in the cache')
    expect(row).toContain('<span class="desk-text-caption studio-failure" role="alert">the server (https://fornax.example:8443): qwen3-4b doesn&#x27;t fit')
  })

  it('has no actions, and says why when there is something to say, where the placement takes none', () => {
    expect(buttons(drawn({ load: false, pin: false, note: null }))).toEqual([])
    const html = drawn({ load: false, pin: false, note: `${SERVER} manages its own models` })
    expect(buttons(html)).toEqual([])
    expect(html).toContain(`<p class="studio-get-off desk-text-small desk-text-muted">${SERVER} manages its own models</p>`)
  })

  it('says the host\'s Fornax4j server is off where Load would be, hosted with none; nothing standalone or hosted with one', () => {
    const note = `<p class="studio-get-off desk-text-small desk-text-muted">${HOST_SERVER_OFF}</p>`
    const here = { placement: 'local', server: null, provided: false, valid: true, problem: null, features: { load: 'local' } } as const
    const off = drawn(modelActions({ ...here, local: 'off' }, true, null), true)
    expect(buttons(off)).toEqual([])
    expect(off).toContain(note)
    expect(buttons(drawn(modelActions({ ...here, local: 'on' }, false, null)))).toEqual(['Load', 'Unload'])
    expect(drawn(modelActions({ ...here, local: 'on' }, false, null))).not.toContain(HOST_SERVER_OFF)
    given({ ...status(model('a', 'a')), cacheRoot: null, server: SERVER } as unknown as Status)
    const served = drawn(modelActions({ ...here, placement: 'server', server: SERVER, provided: true, local: 'off', features: { load: 'server' } }, true, SERVER), true)
    expect(buttons(served)).toEqual(['Load', 'Pin'])
    expect(served).not.toContain(HOST_SERVER_OFF)
  })

  it('is as it was until the placement is known: here, Load and Unload; hosted, or a server\'s list, none', () => {
    const unknown = (hosted: boolean) => renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, getModels: null }))
    expect(buttons(unknown(false))).toEqual(['Load', 'Unload'])
    expect(buttons(unknown(true))).toEqual([])
    given({ ...status(model('a', 'a')), cacheRoot: null, server: SERVER } as unknown as Status)
    expect(buttons(unknown(false))).toEqual([])
  })

  it('counts no models to get with Get models off, so a search that matches nothing says so', () => {
    given(status())
    const html = renderToStaticMarkup(createElement(ModelLists, { query: 'whisper', onQuery: () => {}, hosted: true }))
    expect(html).toContain('No models match')
    expect(html).toContain('Nothing in the cache that Fornax can run yet.')
    expect(html).not.toContain('Get one above')
  })
})

describe('Get models, where models run', () => {
  const drawn = (getModels: Parameters<typeof ModelLists>[0]['getModels'], hosted = false) =>
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, getModels }))

  it('is the list to get, wherever the files go', () => {
    expect(drawn({ on: localDownloads })).toContain('Get models')
    expect(drawn({ on: serverDownloads('https://fornax.example') }, true)).toContain('Get models')
  })

  it('is a line saying who manages the models when it is off, and counts nothing to get', () => {
    const off = 'https://fornax.example manages its own models: it doesn\'t download them on request.'
    const html = drawn({ off }, true)
    expect(html).not.toContain('Get models')
    expect(html).toContain(`<p class="studio-get-off desk-text-small desk-text-muted">${off.replace("'", '&#x27;')}</p>`)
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
    // no actions until the placement says the server takes them (an older backend refused them)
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
    expect(down).toContain('250\u00a0B of 1000\u00a0B')
    expect(fail).toContain('Download failed')
    expect(fail).toContain(`Its download on ${SERVER} failed: the server&#x27;s token can&#x27;t read it`)
  })

  it('finds a model added by you under the kind its lookup said: ready, or failed (fornax-studio#139)', () => {
    const embed = (ref: string): AddedModel => ({
      ref, license: 'apache-2.0', licenseLink: null, cardUrl: `https://huggingface.co/${ref.split(':')[0]}`, files: ['embed-Q8_0.gguf'],
      server: SERVER, added: '2026-12-07T10:00:00.000Z', kind: 'embedding',
    })
    const store = new Map([[ADDED_KEY, JSON.stringify([embed('acme/ready-GGUF:Q8_0'), embed('acme/fail-GGUF:Q8_0')])]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    given(onServer(
      served('embedding:acme/ready-GGUF:Q8_0', 'ready', { kind: 'embedding' }),
      served('embedding:acme/fail-GGUF:Q8_0', 'fail', { kind: 'embedding', available: false, download: { state: 'failed', code: 'insufficient_disk', message: 'no room' } }),
    ))
    const html = renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: serverDownloads(SERVER) } }))
    vi.unstubAllGlobals()
    const [ready, fail] = rows(html, 'Models added by you')
    expect(ready).toContain('On the server')
    expect(fail).toContain('Failed')
    expect(fail).toContain('no room')
  })

  it('follows where models run while the window is open, and puts none of the server\'s failures on this computer\'s rows (fornax-studio#93)', () => {
    const failed = served('chat:acme/fail-GGUF:Q4_K_M', 'fail', { available: false, download: { state: 'failed', code: 'insufficient_disk', message: 'no room' } })
    const ready = served('chat:acme/ready-GGUF:Q4_K_M', 'ready')
    given(onServer(failed, ready))
    // the placement is read again as the polled status moves to another place
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: localDownloads } }))
    expect(following.current).toBe(SERVER)
    // the status is the server's, Get models still this computer's: none of the server's is said of a local row
    expect(getModels.current?.failedOnServer?.('acme/fail-GGUF:Q4_K_M', null)).toBeNull()
    expect(getModels.current?.onServer?.('acme/ready-GGUF:Q4_K_M', null)).toBe(false)
    // once both are the server's, they are
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: serverDownloads(SERVER) } }))
    expect(getModels.current?.failedOnServer?.('acme/fail-GGUF:Q4_K_M', null)).toMatchObject({ message: expect.stringContaining('no room') })
    expect(getModels.current?.onServer?.('acme/ready-GGUF:Q4_K_M', null)).toBe(true)
  })

  it('says why it listed nothing when the server couldn\'t be asked', () => {
    given({ ...onServer(), problem: `can't reach the server (${SERVER})` } as Status)
    const html = draw('')
    expect(html).toContain(`Studio couldn&#x27;t list the server&#x27;s models: can&#x27;t reach the server (${SERVER})`)
    expect(html).toContain(`${SERVER} serves no model Studio runs yet.`)
  })
})

describe('a context size, for a model that takes one (#103)', () => {
  const SERVER = 'https://fornax.example:8443'
  const THERE: ModelActions = { load: true, pin: true, note: null }
  const sizedModel = (extra: Partial<Model> = {}) =>
    model('chat:qwen3-0.6b', 'Qwen3 0.6B', { parts: [], takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra })
  /** The buttons in the model's action cell, by their words, each pressed. */
  const press = (m: Model) => {
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, actions: THERE, getModels: null }))
    const cell = table.columns.find(c => c.key === 'action')?.render?.(m as never)
    const found: ReactElement<{ onClick: () => void; children: ReactNode }>[] = []
    const walk = (node: unknown) => {
      if (!isValidElement<{ children?: ReactNode }>(node)) return
      if (node.type === Button) found.push(node as ReactElement<{ onClick: () => void; children: ReactNode }>)
      ;[node.props.children].flat().forEach(walk)
    }
    walk(cell)
    for (const b of found) b.props.onClick()
    return found.map(b => b.props.children)
  }

  it('asks which size before it loads or pins one not loaded, and loads or pins any other at once', () => {
    const load = vi.fn(), pin = vi.fn()
    given({ ...status(sizedModel()), cacheRoot: null, server: SERVER } as unknown as Status)
    studio.current = { ...studio.current, load, pin }
    expect(press(sizedModel())).toEqual(['Load…', 'Pin…'])
    expect(load).not.toHaveBeenCalled()
    expect(pin).not.toHaveBeenCalled()
    // loaded, it is pinned with the context it has
    expect(press(sizedModel({ loaded: true }))).toEqual(['Unload', 'Pin'])
    expect(pin).toHaveBeenCalledWith('chat:qwen3-0.6b', true)
    // one that takes no size (an embedding model), or from a backend that doesn't say, loads at once
    expect(press(sizedModel({ takesContext: false }))).toEqual(['Load', 'Pin'])
    expect(load).toHaveBeenCalledWith('chat:qwen3-0.6b')
    expect(press(model('chat:old', 'old', { parts: [] }))).toEqual(['Load', 'Pin'])
  })

  it('loads or pins with the size chosen', async () => {
    const load = vi.fn(async () => {}), pin = vi.fn(async () => {})
    await sized('load', 'chat:qwen3-0.6b', 32768, { load, pin })
    expect(load).toHaveBeenCalledWith('chat:qwen3-0.6b', 32768)
    await sized('pin', 'chat:qwen3-0.6b', 40960, { load, pin })
    expect(pin).toHaveBeenCalledWith('chat:qwen3-0.6b', true, 40960)
  })

  it('closes the picker once the model is loaded or loading elsewhere, stops offering a size, or is gone, and draws it with the model as listed now', () => {
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ contextLength: 16384 })])?.contextLength).toBe(16384)
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ loaded: true })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ loading: true })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ takesContext: false })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [])).toBeNull()
    expect(stillSizing(null, [sizedModel()])).toBeNull()
  })

  it('says a loaded or loading model\'s context of its window on its row, and nothing of one not loaded', () => {
    expect(detailWithContext(sizedModel({ loaded: true, contextLength: 32768 }), SERVER)).toBe(`On ${SERVER} · Context 32K of 40K`)
    expect(detailWithContext(sizedModel({ loading: true, contextLength: 32768 }), SERVER)).toBe(`On ${SERVER} · Context 32K of 40K`)
    expect(detailWithContext(sizedModel(), SERVER)).toBe(`On ${SERVER}`)
    given({ ...status(sizedModel({ loaded: true, contextLength: 32768 })), cacheRoot: null, server: SERVER } as unknown as Status)
    expect(rows(renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, actions: THERE, getModels: null })), `Models on ${SERVER}`)[0])
      .toContain('Context 32K of 40K')
  })
})

describe('a larger context asked for from the chat', () => {
  const sizedModel = (extra: Partial<Model> = {}) => model('chat:qwen3', 'Qwen3', { takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra })
  it('waits while the model is still loaded or loading, then opens the picker', () => {
    expect(largerContextStep('chat:qwen3', [sizedModel({ loaded: true })], new Map())).toBe('wait')
    expect(largerContextStep('chat:qwen3', [sizedModel({ loading: true })], new Map())).toBe('wait')
    expect(largerContextStep('chat:qwen3', [sizedModel()], new Map())).toBe('open')
  })

  it('is dropped where the unload failed, or the model is gone or takes no size', () => {
    expect(largerContextStep('chat:qwen3', [sizedModel({ loaded: true })], new Map([['chat:qwen3', 'refused']]))).toBe('drop')
    expect(largerContextStep('chat:qwen3', [], new Map())).toBe('drop')
    expect(largerContextStep('chat:qwen3', [sizedModel({ takesContext: false })], new Map())).toBe('drop')
  })
})
